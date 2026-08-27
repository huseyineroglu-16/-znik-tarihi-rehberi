import { NextResponse } from 'next/server';

/**
 * TEK kanonik güvenli hata zarfı (spec §8.2).
 *
 * Sahiplik: api-security primitiflerinin uygulama sahibi backend-api.
 * Tüm API route'ları bu modül üzerinden hata döner; yerel hata-format
 * kopyaları YARATILMAZ (AGENTS.md §4).
 *
 * Format: { error: { code, message, details? } }
 *  - message: kullanıcıya genel ve güvenli metin (iç mesaj/stack SIZMAZ).
 *  - details: YALNIZCA validation alan hataları gibi güvenli bilgi.
 */

/**
 * Kanonik hata kodları — istemci sözleşmesinin parçası, kararlıdır.
 *
 * Faz 7 eklentileri (upload hattı, backend-api):
 *  - UNSUPPORTED_MEDIA_TYPE: gövde/dosya content-type politikası ihlali (415)
 *  - INVALID_FILE: dosya doğrulama reddi — magic mismatch, bozuk içerik,
 *    izin verilmeyen tür (400; ayrıntılar details.fields üzerinden güvenli)
 *  - PUBLISH_BLOCKED: publish-gate reddi — scan CLEAN değil / onay yok (409)
 *
 * Faz 6 eklentileri (routing, backend-api):
 *  - ROUTING_UNAVAILABLE: yönlendirme sağlayıcısı geçici olarak yanıt
 *    veremiyor (timeout/upstream hatası/no-route/geçersiz yanıt) → 502
 *  - ROUTING_NOT_CONFIGURED: yönlendirme sağlayıcısı yapılandırılmamış
 *    (ör. MAPBOX_SECRET_TOKEN yok) → 503. Mesajlar generic'tir.
 */
export const API_ERROR_CODES = [
  'VALIDATION_ERROR',
  'BAD_REQUEST',
  'INVALID_LANGUAGE',
  'NOT_FOUND',
  'METHOD_NOT_ALLOWED',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'UNSUPPORTED_MEDIA_TYPE',
  'INVALID_FILE',
  'PUBLISH_BLOCKED',
  'ROUTING_UNAVAILABLE',
  'ROUTING_NOT_CONFIGURED',
  'INTERNAL_ERROR',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  VALIDATION_ERROR: 400,
  BAD_REQUEST: 400,
  INVALID_LANGUAGE: 400,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  UNSUPPORTED_MEDIA_TYPE: 415,
  INVALID_FILE: 400,
  PUBLISH_BLOCKED: 409,
  ROUTING_UNAVAILABLE: 502,
  ROUTING_NOT_CONFIGURED: 503,
  INTERNAL_ERROR: 500,
};

/** details içinde izin verilen tek şekil: güvenli alan-hata listesi. */
export interface ApiErrorDetails {
  fields?: ReadonlyArray<{ field: string; reason: string }>;
}

/** Kodun bilinen kanonik kod olduğunu runtime doğrular (fail-closed). */
function isApiErrorCode(code: string): code is ApiErrorCode {
  return (API_ERROR_CODES as readonly string[]).includes(code);
}

/**
 * Kontrollü API hatası. Handler'lar bunı fırlatır; withApiHandler
 * toSafeErrorResponse ile zarfa çevirir. Message GENERIC olmalıdır.
 */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details?: ApiErrorDetails;

  constructor(
    code: ApiErrorCode,
    message: string,
    options?: { details?: ApiErrorDetails; status?: number },
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = options?.status ?? STATUS_BY_CODE[code];
    this.details = options?.details;
  }
}

/** Güvenli hata gövdesi — serileştirilecek tek şekil. */
export function buildErrorBody(
  code: ApiErrorCode,
  message: string,
  details?: ApiErrorDetails,
): { error: { code: ApiErrorCode; message: string; details?: ApiErrorDetails } } {
  return details
    ? { error: { code, message, details } }
    : { error: { code, message } };
}

/**
 * Herhangi bir hatayı güvenli Response'a çevirir (spec §8.2, §21.3).
 *
 * - ApiError → kendi status/code/message'ı (details güvenli şekildedir).
 * - Bilinmeyen hata → 500 INTERNAL_ERROR + generic mesaj; gerçek hata
 *   YALNIZCA sunucu log'una düşer (console.error), yanıta SIZMAZ.
 */
export function toSafeErrorResponse(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json(
      buildErrorBody(err.code, err.message, err.details),
      { status: err.status },
    );
  }

  // Bilinmeyen hata: iç detay yalnızca sunucu log'unda.
  console.error('[api] unhandled error', {
    name: err instanceof Error ? err.name : typeof err,
    message: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });

  return NextResponse.json(
    buildErrorBody('INTERNAL_ERROR', 'Beklenmeyen bir hata oluştu.'),
    { status: 500 },
  );
}
