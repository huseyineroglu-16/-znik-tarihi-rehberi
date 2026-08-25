import type { NextRequest } from 'next/server';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { extractAuditRequestContext } from '@/lib/audit/request-context';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { toSafeErrorResponse } from './safeError';
import { applyCorsHeaders, buildPreflightResponse } from './cors';
import {
  enforceNamedRateLimit,
  resolveIpKey,
  type RateLimitKeyParts,
} from './rate-limit';
import { getRateLimitRule, type RateLimitKeyName } from './rate-limit.config';
import { isUuid } from './validate';

/**
 * Kanonik API route sarmalayıcı (spec §8.1, §8.5).
 *
 * Sahiplik: api-security primitiflerinin uygulama sahibi backend-api.
 * Tüm public/admin API route'ları bu sarmalayıcıdan geçer; her endpoint
 * için tek noktadan şu kontroller bağlanır:
 *
 *  1. Metot kısıtı (405 + Allow)
 *  2. Payload boyut sınırı (413) + GÜVENLİ gövde parse (§8.5) — JSON veya
 *     multipart/form-data (bodyMode; Faz 7 upload hattı)
 *  3. Rate limit — fail-closed; 429 + Retry-After + generic mesaj (§8.5)
 *  4. Rate limit bloğu audit'i (yalnızca auditBlock kuralları; §17.1)
 *  5. Bilinmeyen hata → tutarlı güvenli 500 (stack SIZMAZ; §8.2)
 *  6. CORS: explicit allowlist (§8.5)
 *
 * Audit/auth primitifleri KOPYALANMAZ — kanonik modüller çağrılır.
 */

export const DEFAULT_MAX_BODY_BYTES = 16 * 1024;

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

export interface ApiHandlerContext<P extends Record<string, string | string[]>> {
  request: NextRequest;
  /** Çözülmüş (await edilmiş) route parametreleri. */
  params: P;
  /** Güvenle parse edilmiş JSON body (bodyMode 'json' iken); yoksa null. */
  body: Record<string, unknown> | null;
  /**
   * Güvenle parse edilmiş multipart/form-data gövdesi (bodyMode 'multipart'
   * iken body'li metotlarda); yoksa null. Dosya/alan erişimi buradan yapılır.
   */
  form: FormData | null;
  /** URL search parametreleri (sadeleştirilmiş erişim). */
  searchParams: URLSearchParams;
  /** Kanonik audit request bağlamı (audit-logging sahipliği). */
  requestContext: ReturnType<typeof extractAuditRequestContext>;
}

export type ApiHandler<P extends Record<string, string | string[]>> = (
  ctx: ApiHandlerContext<P>,
) => Promise<Response> | Response;

/**
 * Body parse edilmeden önce çalıştırılan guard. Özellikle multipart upload
 * endpoint'lerinde kimlik/CSRF kontrolünün büyük bir gövdeyi belleğe
 * almadan yapılmasını sağlar.
 */
export type ApiPreBodyGuard = (
  request: NextRequest,
) => Promise<Response | void> | Response | void;

export interface WithApiHandlerOptions {
  /** Uygulanacak kanonik rate-limit kuralı (zorunlu — limitsiz endpoint OLMAZ). */
  rateLimit: RateLimitKeyName;
  /** İzin verilen metotlar (savunma derinliği; export edilen fonksiyonla uyumlu). */
  methods: readonly ('GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS')[];
  /** Body'li metotlar için payload üst sınırı (byte). */
  maxBodyBytes?: number;
  /**
   * Gövde işleme modu (Faz 7 upload hattı eklentisi):
   *  - 'json' (varsayılan): application/json ZORUNLU + güvenli JSON parse.
   *    JSON content-type politikası YALNIZCA bu modu bağlar — multipart
   *    upload endpoint'leri için değil (spec §8.4 upload endpoint'leri
   *    multipart/form-data taşır).
   *  - 'multipart': multipart/form-data ZORUNLU + formData() parse +
   *    toplam boyut sınırı (content-length öncesi + parse sonrası savunma).
  */
  bodyMode?: 'json' | 'multipart';
  /**
   * Body parse edilmeden önce çalışacak opsiyonel yetki guard'ı. Bir Response
   * dönerse handler ve body parse çalıştırılmaz.
   */
  preBodyGuard?: ApiPreBodyGuard;
}

function noStore(response: Response): Response {
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

/**
 * Kanonik 429 yanıtı (§8.5: Retry-After + generic mesaj). withApiHandler
 * içi VE post-auth rate limit uygulayan admin upload route'ları tarafından
 * ORTAK kullanılır — ikinci bir 429 formatı YARATILMAZ.
 */
export function rateLimitedResponse(retryAfterSec: number): Response {
  const response = new Response(
    JSON.stringify({
      error: {
        code: 'RATE_LIMITED',
        message: 'Çok fazla istek. Lütfen daha sonra tekrar deneyin.',
      },
    }),
    {
      status: 429,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'retry-after': String(Math.max(1, retryAfterSec)),
      },
    },
  );
  return noStore(response);
}

/**
 * Rate limit bloğunu audit'e yazar (yalnızca auditBlock kuralları).
 * Blok kararı ZATE verilmiştir; audit yazılamaması bloğu geri ALMAZ
 * (fail-closed yönü deny'dir) — yalnızca sunucu log'una düşer.
 */
async function auditRateLimitBlock(
  request: NextRequest,
  ruleName: string,
): Promise<void> {
  const ctx = extractAuditRequestContext(request);
  const result = await writeAuditLog({
    action: AUDIT_ACTIONS.RATE_LIMIT_BLOCK,
    entityType: 'api',
    entityId: new URL(request.url).pathname,
    afterData: { rule: ruleName },
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    requestId: ctx.requestId,
    result: 'failure',
  });
  if (!result.ok) {
    console.error('[api] rate_limit_block audit could not be persisted', {
      rule: ruleName,
      path: new URL(request.url).pathname,
    });
  }
}

/** Rate limit uygular; blokta kanonik audit + 429 üretir. */
async function enforceRateLimitWithAudit(
  request: NextRequest,
  ruleName: RateLimitKeyName,
  parts: RateLimitKeyParts,
): Promise<Response | null> {
  const decision = await enforceNamedRateLimit(ruleName, parts);
  if (decision.ok) return null;
  if (getRateLimitRule(ruleName).auditBlock) {
    await auditRateLimitBlock(request, ruleName);
  }
  return rateLimitedResponse(decision.decision?.retryAfterSec ?? 60);
}

/**
 * Route handler üretir. Next.js 15 imzasıyla uyumlu:
 * `(request: NextRequest, ctx?: { params: Promise<P> }) => Promise<Response>`
 */
export function withApiHandler<P extends Record<string, string | string[]> = Record<string, string>>(
  options: WithApiHandlerOptions,
  handler: ApiHandler<P>,
): (request: NextRequest, routeCtx: { params: Promise<P> }) => Promise<Response> {
  return async function apiHandler(request, routeCtx) {
    try {
      // ---- 0) Preflight ----
      if (request.method === 'OPTIONS') {
        // L-4: Allow-Methods handler'ın metot listesinden üretilir.
        return buildPreflightResponse(request, options.methods);
      }

      // ---- 1) Metot kısıtı ----
      if (!options.methods.includes(request.method as (typeof options.methods)[number])) {
        const response = new Response(
          JSON.stringify({
            error: {
              code: 'METHOD_NOT_ALLOWED',
              message: 'Bu uç nokta için desteklenmeyen metot.',
            },
          }),
          {
            status: 405,
            headers: {
              allow: options.methods.join(', '),
              'content-type': 'application/json; charset=utf-8',
            },
          },
        );
        return noStore(applyCorsHeaders(request, response));
      }

      // ---- 2) Payload sınırı + güvenli gövde parse ----
      const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
      const bodyMode = options.bodyMode ?? 'json';
      let body: Record<string, unknown> | null = null;
      let form: FormData | null = null;
      let bodyInvalid = false;
      let rateLimitChecked = false;

      if (BODY_METHODS.has(request.method)) {
        const contentLength = Number.parseInt(
          request.headers.get('content-length') ?? '',
          10,
        );
        if (Number.isFinite(contentLength) && contentLength > maxBodyBytes) {
          return noStore(
            applyCorsHeaders(
              request,
              new Response(
                JSON.stringify({
                  error: {
                    code: 'PAYLOAD_TOO_LARGE',
                    message: 'İstek gövdesi çok büyük.',
                  },
                }),
                {
                  status: 413,
                  headers: { 'content-type': 'application/json; charset=utf-8' },
                },
              ),
            ),
          );
        }

        // IP-only admin/public body rules can be enforced before parsing. In
        // particular adminUpload's existing pre-auth IP bucket must not be
        // bypassed by the early auth return; the upload route adds the
        // user+IP bucket after authorization as a second layer.
        const rule = getRateLimitRule(options.rateLimit);
        if (!rule.keyBy.includes('anonymousId')) {
          const preAuthRateLimitResponse = await enforceRateLimitWithAudit(
            request,
            options.rateLimit,
            { ip: resolveIpKey(request) },
          );
          rateLimitChecked = true;
          if (preAuthRateLimitResponse) {
            return noStore(
              applyCorsHeaders(request, preAuthRateLimitResponse),
            );
          }
        }

        // Multipart parser büyük/chunked gövdeleri belleğe alabilir. Upload
        // route'ları burada kanonik auth+CSRF guard'ını çalıştırır; yetkisiz
        // istekler formData() çağrılmadan reddedilir.
        if (options.preBodyGuard) {
          const guardResponse = await options.preBodyGuard(request);
          if (guardResponse) {
            return noStore(applyCorsHeaders(request, guardResponse));
          }
        }

        if (bodyMode === 'multipart') {
          // ---- multipart/form-data yolu (upload hattı, spec §8.4/§10) ----
          // Content-Type politikası: JSON zorunluluğu yalnızca JSON gövdeler
          // içindi; upload endpoint'leri multipart ZORUNLU kılar (415).
          const contentType = (request.headers.get('content-type') ?? '').trim();
          if (!/^multipart\/form-data\b/i.test(contentType)) {
            return noStore(
              applyCorsHeaders(
                request,
                new Response(
                  JSON.stringify({
                    error: {
                      code: 'UNSUPPORTED_MEDIA_TYPE',
                      message: 'İstek gövdesi multipart/form-data olmalıdır.',
                    },
                  }),
                  {
                    status: 415,
                    headers: {
                      'content-type': 'application/json; charset=utf-8',
                      accept: 'application/json',
                    },
                  },
                ),
              ),
            );
          }

          let parsedForm: FormData;
          try {
            parsedForm = await request.formData();
          } catch {
            return noStore(applyCorsHeaders(request, badRequestResponse()));
          }
          // Parse-sonrası toplam boyut sınırı (savunma derinliği):
          // content-length yoksa/sahteyse (chunked) tek güvenlik budur.
          let totalBytes = 0;
          for (const value of parsedForm.values()) {
            totalBytes +=
              typeof value === 'string'
                ? value.length
                : value.size;
            if (totalBytes > maxBodyBytes) {
              return noStore(
                applyCorsHeaders(
                  request,
                  new Response(
                    JSON.stringify({
                      error: {
                        code: 'PAYLOAD_TOO_LARGE',
                        message: 'İstek gövdesi çok büyük.',
                      },
                    }),
                    {
                      status: 413,
                      headers: { 'content-type': 'application/json; charset=utf-8' },
                    },
                  ),
                ),
              );
            }
          }
          form = parsedForm;
        } else {
          // ---- JSON yolu (varsayılan) ----
          let text: string;
          try {
            text = await request.text();
          } catch {
            return noStore(applyCorsHeaders(request, badRequestResponse()));
          }
          if (text.length > maxBodyBytes) {
            return noStore(
              applyCorsHeaders(
                request,
                new Response(
                  JSON.stringify({
                    error: {
                      code: 'PAYLOAD_TOO_LARGE',
                      message: 'İstek gövdesi çok büyük.',
                    },
                  }),
                  {
                    status: 413,
                    headers: { 'content-type': 'application/json; charset=utf-8' },
                  },
                ),
              ),
            );
          }

          // L-3: dolu gövdeli isteklerde Content-Type application/json ZORUNLU.
          // Boş gövde güvenli işlenir (aşağıda {} olarak parse edilir).
          if (text.length > 0) {
            const contentType = (request.headers.get('content-type') ?? '').trim();
            if (!/^application\/json\b/i.test(contentType)) {
              return noStore(
                applyCorsHeaders(
                  request,
                  new Response(
                    JSON.stringify({
                      error: {
                        code: 'UNSUPPORTED_MEDIA_TYPE',
                        message: 'İstek gövdesi application/json olmalıdır.',
                      },
                    }),
                    {
                      status: 415,
                      headers: {
                        'content-type': 'application/json; charset=utf-8',
                        accept: 'application/json',
                      },
                    },
                  ),
                ),
              );
            }
          }

          try {
            const parsed: unknown = text.length === 0 ? {} : JSON.parse(text);
            if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
              bodyInvalid = true;
            } else {
              body = parsed as Record<string, unknown>;
            }
          } catch {
            // JSON parse hatası güvenli şekilde döndürülür (§8.5) — ama
            // önce rate limit (aşağıda) yine de işletilir.
            bodyInvalid = true;
          }
        }
      }

      // ---- 3) Rate limit (fail-closed) ----
      // anonymousId yalnızca geçerli UUID ise anahtara girer; bozuk gövde
      // IP kovasına düşer (rate limit atlanamaz).
      const parts: RateLimitKeyParts = {
        ip: resolveIpKey(request),
        anonymousId:
          body && isUuid(body.anonymousId)
            ? (body.anonymousId as string).toLowerCase()
            : undefined,
      };
      if (!rateLimitChecked) {
        const rateLimitResponse = await enforceRateLimitWithAudit(
          request,
          options.rateLimit,
          parts,
        );
        if (rateLimitResponse) {
          return noStore(applyCorsHeaders(request, rateLimitResponse));
        }
      }

      // ---- 4) Gövde parse hatası (rate limit sonrası güvenli yanıt) ----
      if (bodyInvalid) {
        return noStore(applyCorsHeaders(request, badRequestResponse()));
      }

      // ---- 5) Handler ----
      const params = ((await routeCtx?.params) ?? {}) as P;
      const result = await handler({
        request,
        params,
        body,
        form,
        searchParams: new URL(request.url).searchParams,
        requestContext: extractAuditRequestContext(request),
      });
      return applyCorsHeaders(request, result);
    } catch (err) {
      // ApiError → kendi status'u; bilinmeyen → generic 500 (stack sızmaz).
      return noStore(applyCorsHeaders(request, toSafeErrorResponse(err)));
    }
  };
}

function badRequestResponse(): Response {
  return new Response(
    JSON.stringify({
      error: {
        code: 'BAD_REQUEST',
        message: 'Geçersiz istek gövdesi.',
      },
    }),
    {
      status: 400,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    },
  );
}
