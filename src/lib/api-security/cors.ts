/**
 * Kanonik CORS politikası (spec §8.5).
 *
 * Sahiplik: api-security primitiflerinin uygulama sahibi backend-api.
 *
 * - Yalnızca explicit origin listesi (env: API_ALLOWED_ORIGINS, virgülle ayrılmış).
 * - Wildcard + credentials YASAK (AGENTS.md §7).
 * - Origin eşleşmezse CORS header SET EDİLMEZ (tarayıcı cross-origin
 *   okumayı zaten engeller — fail-closed).
 * - Public API credentials kullanmaz; Access-Control-Allow-Credentials
 *   asla yazılmaz.
 */

const CORS_MAX_AGE_SECONDS = 600; // §8.5 "makul" preflight cache

/** Env'den izinli origin listesini çözer (origin normalizasyonuyla). */
export function getAllowedOrigins(): string[] {
  const raw = process.env.API_ALLOWED_ORIGINS;
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '*'); // wildcard explicit reddedilir
}

/**
 * Response'a (gerekirse) CORS header'larını ekler.
 * Origin header'ı yoksa veya listede yoksa hiçbir CORS header yazılmaz.
 */
export function applyCorsHeaders(request: Request, response: Response): Response {
  const origin = request.headers.get('origin');
  if (!origin) return response;

  const allowed = getAllowedOrigins();
  if (allowed.length === 0 || !allowed.includes(origin)) return response;

  response.headers.set('Access-Control-Allow-Origin', origin);
  response.headers.set('Vary', 'Origin');
  return response;
}

/**
 * Credential-free PUBLIC asset CORS header'ları (spec §8.5, §10.5, §18.4).
 *
 * Kullanım amacı: sandbox iframe içinde çalışan 3D viewer
 * (`sandbox="allow-scripts"`, allow-same-origin YOK → opaque
 * `Origin: null`) model-viewer ile YAYINLANMIŞ public medyayı (GLB vb.)
 * fetch edebilsin.
 *
 * - `Access-Control-Allow-Origin: *` — §8.5/AGENTS.md §7 "wildcard +
 *   credentials YASAK" kuralıyla ÇELİŞMEZ: bu yol credential KULLANMAZ.
 *   `Access-Control-Allow-Credentials` ASLA yazılmaz (yazılsa tarayıcı
 *   wildcard ACAO'yu zaten reddederdi).
 * - `Access-Control-Allow-Methods: GET, OPTIONS` — yalnız okuma.
 * - `Vary: Origin` — cache doğruluğu.
 *
 * YALNIZCA publish-gate'ten geçmiş immutable public içerik sunan
 * credential'sız GET route'larında kullanılır (ör.
 * /media/public/[...key]). Karantina/admin/auth yollarında KULLANILMAZ;
 * bu route'lar explicit allowlist (applyCorsHeaders) ile kalır.
 */
export function applyPublicAssetCorsHeaders(response: Response): Response {
  response.headers.set('Access-Control-Allow-Origin', '*');
  response.headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
  response.headers.set('Vary', 'Origin');
  // Bilinçli olarak YOK: Access-Control-Allow-Credentials.
  return response;
}

/**
 * Preflight (OPTIONS) yanıtı üretir; izinli origin yoksa 204 döner.
 * `methods`: handler'ın izin verdiği metot listesi — Allow-Methods BUNDAN
 * üretilir (güvenlik incelemesi L-4; handler'da olmayan metot preflight'te
 * vaat EDİLMEZ).
 */
export function buildPreflightResponse(
  request: Request,
  methods: readonly string[] = ['GET', 'POST', 'OPTIONS'],
): Response {
  const response = new Response(null, { status: 204 });
  applyCorsHeaders(request, response);
  const requestMethod = request.headers.get('access-control-request-method');
  if (requestMethod) {
    const allowed = [...methods, 'OPTIONS'].join(', ');
    response.headers.set('Access-Control-Allow-Methods', allowed);
    response.headers.set('Access-Control-Allow-Headers', 'Content-Type');
    response.headers.set('Access-Control-Max-Age', String(CORS_MAX_AGE_SECONDS));
  }
  return response;
}
