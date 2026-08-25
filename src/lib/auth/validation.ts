/**
 * Auth modülü içi ortak girdi doğrulama yardımcıları (auth-rbac sahipliği).
 *
 * Genel amaçlı request-validation primitifi DEĞİL (api-security, Faz 4);
 * yalnızca auth endpoint'lerinin kendi alan doğrulamaları.
 */

const EMAIL_PATTERN = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{1,24}$/;
export const EMAIL_MAX_LENGTH = 254;

/** E-posta biçim/uzunluk doğrulaması (normalize: trim + lowercase). */
export function normalizeAndValidateEmail(
  value: unknown,
): { ok: true; email: string } | { ok: false } {
  if (typeof value !== 'string') return { ok: false };
  const email = value.trim().toLowerCase();
  if (email.length === 0 || email.length > EMAIL_MAX_LENGTH) return { ok: false };
  if (!EMAIL_PATTERN.test(email)) return { ok: false };
  return { ok: true, email };
}

/** JSON body boyut sınırı (byte) — auth payload'ları küçüktür. */
export const AUTH_BODY_MAX_BYTES = 8 * 1024;

/** Güvenli JSON body okuma; boyut/hatalı JSON'da null döner (fail-closed). */
export async function readJsonBody(
  request: Request,
): Promise<Record<string, unknown> | null> {
  const contentLength = Number.parseInt(
    request.headers.get('content-length') ?? '',
    10,
  );
  if (Number.isFinite(contentLength) && contentLength > AUTH_BODY_MAX_BYTES) {
    return null;
  }
  let text: string;
  try {
    text = await request.text();
  } catch {
    return null;
  }
  if (text.length > AUTH_BODY_MAX_BYTES) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}
