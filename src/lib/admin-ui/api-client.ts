/**
 * Admin API istemci sarmalayıcı — admin-frontend sahipliğinde UI katmanı.
 *
 * GÜVENLİK MODELİ (spec §6.4, §8.2, §9.2):
 *  - Oturum HttpOnly cookie'dedir (`iznik_admin_session`); bu katmanda
 *    token/secret TUTULMAZ, localStorage KULLANILMAZ. Kimlik sunucuda
 *    kanonik requireRole ile doğrulanır — bu istemci yalnızca UX'tir.
 *  - CSRF: double-submit deseni (src/lib/auth/csrf.ts — kanonik sahiplik:
 *    auth-rbac). `iznik_admin_csrf` cookie'si JS-OKUNABİLİR tasarlanmıştır;
 *    değer okunup `x-csrf-token` header'ına AYNEN yazılır. Mutasyon
 *    isteği CSRF cookie'si yoksa HİÇ GÖNDERİLMEZ (kabul kriteri 3).
  *  - 401 → /admin/login'e yönlendirme (oturum süresi/iptal UX'ü).
  *  - Hatalar `{ error: { code, message, details? } }` zarfından okunur; zarf
  *    yoksa durum koduna göre GENERIC mesaj — iç detay/stack ASLA gösterilmez.
  *    `details.fields` (safeError.ts sözleşmesinin TEK güvenli detay şekli:
  *    alan adı + kısa sebep) istemciye güvenle yüzeye çıkarılır; savunmacı
  *    biçim kontrolü en fazla 5 alan × 200 karakter ile sınırlıdır.
  */

/** Kanonik değer: src/lib/auth/csrf.ts CSRF_COOKIE_NAME ('iznik_admin_csrf'). */
const CSRF_COOKIE_NAME = 'iznik_admin_csrf';

/** Kanonik değer: src/lib/auth/csrf.ts CSRF_HEADER_NAME ('x-csrf-token'). */
const CSRF_HEADER_NAME = 'x-csrf-token';

/** Oturum cookie adı — bilgi amaçlı mirror; değer ASLA client'a alınmaz. */
export const ADMIN_SESSION_COOKIE_NAME = 'iznik_admin_session';

const ADMIN_LOGIN_PATH = '/admin/login';

/** State değiştiren metotlar — CSRF header zorunlu (spec §6.4). */
const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface AdminApiError {
  /** HTTP durum kodu; yerel reddinde 0. */
  status: number;
  code: string;
  message: string;
  /**
   * Sunucu doğrulama detayı (safeError.ts'in TEK güvenli detay şekli):
   * alan adı + kısa sebep listesi. İç detay/stack DEĞİLDİR.
   */
  fields?: { field: string; reason: string }[];
}

export type AdminApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: AdminApiError };

/** `document.cookie`'den CSRF değerini okur (double-submit; JS-okunabilir cookie). */
export function getCsrfToken(): string | null {
  if (typeof document === 'undefined') return null;
  const raw = document.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${CSRF_COOKIE_NAME}=`)) {
      const value = trimmed.slice(CSRF_COOKIE_NAME.length + 1);
      return value.length > 0 ? value : null;
    }
  }
  return null;
}

/** 401'de login'e yönlendirir (tarayıcı dışı ortamda no-op). */
function redirectToLogin(): void {
  if (typeof window !== 'undefined' && typeof window.location !== 'undefined') {
    window.location.assign(ADMIN_LOGIN_PATH);
  }
}

/** Güvenli zarf mesajı — durum koduna göre generic metin (spec §8.2). */
function genericMessageFor(status: number): string {
  if (status === 403) return 'Bu işlem için yetkiniz yok.';
  if (status === 404) return 'Kayıt bulunamadı.';
  if (status === 409) return 'İşlem şu anki durumla çakışıyor.';
  if (status === 429) return 'Çok fazla istek gönderildi; lütfen bir süre sonra tekrar deneyin.';
  return 'İşlem tamamlanamadı. Lütfen tekrar deneyin.';
}

/**
 * Zarftaki details.fields'i savunmacı biçim kontrolüyle okur (en fazla 5
 * alan, alan adı ≤ 100 / sebep ≤ 200 karakter, yalnızca string değerler).
 * Bilinmeyen şekil → undefined (iç detay YÜZEYE ÇIKMAZ).
 */
function parseFieldDetails(
  details: unknown,
): { field: string; reason: string }[] | undefined {
  if (details === null || typeof details !== 'object') return undefined;
  const raw = (details as { fields?: unknown }).fields;
  if (!Array.isArray(raw)) return undefined;
  const parsed: { field: string; reason: string }[] = [];
  for (const item of raw.slice(0, 5)) {
    if (item === null || typeof item !== 'object') continue;
    const { field, reason } = item as { field?: unknown; reason?: unknown };
    if (typeof field !== 'string' || typeof reason !== 'string') continue;
    parsed.push({ field: field.slice(0, 100), reason: reason.slice(0, 200) });
  }
  return parsed.length > 0 ? parsed : undefined;
}

/** Response gövdesini güvenli şekilde { error } zarfıyla ayrıştırır. */
async function parseErrorResponse(response: Response): Promise<AdminApiError> {
  let code = 'ERROR';
  let message = genericMessageFor(response.status);
  let fields: AdminApiError['fields'];
  try {
    const body: unknown = await response.json();
    if (
      body !== null &&
      typeof body === 'object' &&
      'error' in body &&
      body.error !== null &&
      typeof body.error === 'object'
    ) {
      const envelope = body.error as {
        code?: unknown;
        message?: unknown;
        details?: unknown;
      };
      if (typeof envelope.code === 'string' && envelope.code.length > 0) {
        code = envelope.code;
      }
      // Zarf mesajı zaten server'da generic'tir (safeError sözleşmesi).
      if (typeof envelope.message === 'string' && envelope.message.length > 0) {
        message = envelope.message;
      }
      fields = parseFieldDetails(envelope.details);
    }
  } catch {
    // Gövde JSON değil → generic mesaj kalır; iç detay SIZDIRILMAZ.
  }
  return { status: response.status, code, message, ...(fields ? { fields } : {}) };
}

export interface AdminApiFetchOptions {
  method?: string;
  /** JSON gövde (otomatik content-type: application/json). */
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/**
 * JSON admin isteği. Mutasyonlarda CSRF header'ı OTOMATİK eklenir;
 * cookie yoksa istek GÖNDERİLMEZ ve yerel hata döner.
 */
export async function adminApiFetch<T>(
  path: string,
  options: AdminApiFetchOptions = {},
): Promise<AdminApiResult<T>> {
  const method = (options.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = { ...options.headers };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (MUTATION_METHODS.has(method)) {
    const csrfToken = getCsrfToken();
    if (!csrfToken) {
      return {
        ok: false,
        error: {
          status: 0,
          code: 'CSRF_UNAVAILABLE',
          message: 'Güvenlik doğrulaması hazır değil; sayfayı yenileyip tekrar deneyin.',
        },
      };
    }
    headers[CSRF_HEADER_NAME] = csrfToken;
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
    });
  } catch {
    return {
      ok: false,
      error: { status: 0, code: 'NETWORK_ERROR', message: 'Sunucuya ulaşılamadı.' },
    };
  }

  if (response.status === 401) {
    redirectToLogin();
    return {
      ok: false,
      error: { status: 401, code: 'UNAUTHENTICATED', message: 'Oturum bulunamadı veya süresi doldu.' },
    };
  }

  if (!response.ok) {
    return { ok: false, error: await parseErrorResponse(response) };
  }

  try {
    const data = (await response.json()) as T;
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      error: { status: response.status, code: 'BAD_RESPONSE', message: genericMessageFor(response.status) },
    };
  }
}

/**
 * Multipart upload isteği. Content-type ASLA elle verilmez (tarayıcı
 * boundary üretir); CSRF header'ı mutasyonda zorunludur.
 */
export async function adminApiUpload<T>(path: string, form: FormData): Promise<AdminApiResult<T>> {
  const csrfToken = getCsrfToken();
  if (!csrfToken) {
    return {
      ok: false,
      error: {
        status: 0,
        code: 'CSRF_UNAVAILABLE',
        message: 'Güvenlik doğrulaması hazır değil; sayfayı yenileyip tekrar deneyin.',
      },
    };
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { [CSRF_HEADER_NAME]: csrfToken },
      credentials: 'same-origin',
      body: form,
    });
  } catch {
    return {
      ok: false,
      error: { status: 0, code: 'NETWORK_ERROR', message: 'Sunucuya ulaşılamadı.' },
    };
  }

  if (response.status === 401) {
    redirectToLogin();
    return {
      ok: false,
      error: { status: 401, code: 'UNAUTHENTICATED', message: 'Oturum bulunamadı veya süresi doldu.' },
    };
  }

  if (!response.ok) {
    return { ok: false, error: await parseErrorResponse(response) };
  }

  try {
    const data = (await response.json()) as T;
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      error: { status: response.status, code: 'BAD_RESPONSE', message: genericMessageFor(response.status) },
    };
  }
}
