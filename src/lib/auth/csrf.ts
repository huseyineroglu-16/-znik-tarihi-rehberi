import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Kanonik CSRF koruması — double-submit cookie + HMAC imzası (spec §6.4).
 *
 * Sahiplik: auth-rbac (AGENTS.md §4). Admin mutasyon endpoint'leri bu
 * doğrulamayı requireRole(mutation: true) üzerinden çağırır; ikinci bir CSRF
 * implementasyonu YARATILMAZ.
 *
 * Pattern:
 *  - Sunucu `token.imza` biçiminde değer üretir (token: 128-bit random,
 *    imza: HMAC-SHA256(token, CSRF_SECRET)).
 *  - Cookie (`iznik_admin_csrf`, SameSite=Lax, JS okunabilir — double-submit
 *    için gerekli; HttpOnly DEĞİL) ve istemci isteği `x-csrf-token` header'ında
 *    AYNI değeri gönderir.
 *  - Doğrulama: header === cookie (timing-safe) VE imza geçerli.
 *    HMAC, alt-domain cookie enjeksiyonuna karşı savunma ekler: saldırgan
 *    cookie'ye kendi token'ını yazsa bile imzayı üretemez.
 *  - GET/HEAD/OPTIONS muaf (spec §6.4: yalnızca state değiştiren istekler).
 */

export const CSRF_COOKIE_NAME = 'iznik_admin_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

function getCsrfSecret(): Buffer {
  const raw = process.env.CSRF_SECRET;
  if (!raw || raw.length === 0) {
    throw new Error('CSRF_SECRET is not configured.');
  }
  return createHmac('sha256', raw).update('csrf-key-derivation').digest();
}

function sign(token: string): string {
  return createHmac('sha256', getCsrfSecret())
    .update(token)
    .digest('base64url');
}

/** Yeni CSRF değeri üretir: `token.imza`. Cookie'ye ve header'a aynı değer girer. */
export function issueCsrfToken(): string {
  const token = randomBytes(16).toString('base64url');
  return `${token}.${sign(token)}`;
}

/** Değerin biçimsel olarak `token.imza` olduğunu ve imzanın geçerli olduğunu kontrol eder. */
export function isCsrfTokenWellFormed(value: string): boolean {
  const dot = value.indexOf('.');
  if (dot <= 0 || dot === value.length - 1) return false;
  const token = value.slice(0, dot);
  const signature = value.slice(dot + 1);
  const expected = sign(token);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Timing-safe string eşitliği (aynı uzunluk gerektirir). */
function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export type CsrfValidationResult =
  | { ok: true }
  | { ok: false; reason: 'METHOD_NOT_ALLOWED' | 'MISSING_COOKIE' | 'MISSING_HEADER' | 'MISMATCH' | 'INVALID_SIGNATURE' };

/** Mutasyon metotları — bu istekler CSRF doğrulamasından muaf DEĞİL. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface CsrfRequestLike {
  method: string;
  headers: {
    get(name: string): string | null;
  };
  cookies?: {
    get(name: string): { value: string } | undefined;
  };
}

/**
 * İsteğin CSRF korumasını doğrular.
 * GET/HEAD/OPTIONS muaftır (spec §6.4); diğer metotlarda cookie + header
 * double-submit ve HMAC imza kontrolü zorunludur.
 */
export function validateCsrfRequest(request: CsrfRequestLike): CsrfValidationResult {
  if (SAFE_METHODS.has(request.method.toUpperCase())) {
    return { ok: true };
  }

  const cookieValue = request.cookies?.get(CSRF_COOKIE_NAME)?.value;
  if (!cookieValue) return { ok: false, reason: 'MISSING_COOKIE' };

  const headerValue = request.headers.get(CSRF_HEADER_NAME);
  if (!headerValue) return { ok: false, reason: 'MISSING_HEADER' };

  if (!timingSafeEqualString(headerValue, cookieValue)) {
    return { ok: false, reason: 'MISMATCH' };
  }
  if (!isCsrfTokenWellFormed(headerValue)) {
    return { ok: false, reason: 'INVALID_SIGNATURE' };
  }
  return { ok: true };
}

/** CSRF cookie attribute set'i (JS okunabilir — double-submit gereksinimi). */
export function buildCsrfCookie(value: string): {
  name: typeof CSRF_COOKIE_NAME;
  value: string;
  httpOnly: false;
  secure: boolean;
  sameSite: 'lax';
  path: '/';
} {
  return {
    name: CSRF_COOKIE_NAME,
    value,
    httpOnly: false,
    secure: IS_PRODUCTION,
    sameSite: 'lax',
    path: '/',
  };
}
