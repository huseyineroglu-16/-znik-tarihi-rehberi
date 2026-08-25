import { hash, verify } from '@node-rs/argon2';

/**
 * Kanonik parola politikası + Argon2id hash/verify (spec §6.2).
 *
 * Sahiplik: auth-rbac (AGENTS.md §4). Parola hash'leme için ikinci bir
 * implementasyon/alggoritma YARATILMAZ; tüm admin parola işlemleri bu
 * modül üzerinden geçer.
 *
 * - Algoritma: Argon2id (spec §6.2 izin verilen modern algoritmaların
 *   ilk tercihi).
 * - Parametreler OWASP önerisi: m=19456 KiB, t=2, p=1.
 * - Politika: minimum 12 karakter (spec §6.2).
 */

/** Spec §6.2 — minimum parola uzunluğu. */
export const PASSWORD_MIN_LENGTH = 12;

/** Spec §6.2 — maksimum parola uzunluğu (DoS/hash-abuse koruması). */
export const PASSWORD_MAX_LENGTH = 256;

/** OWASP Argon2id parametreleri (m=19 MiB, t=2, p=1). */
const ARGON2_OPTIONS = {
  memorySize: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export type PasswordPolicyResult =
  | { ok: true }
  | { ok: false; reason: 'TOO_SHORT' | 'TOO_LONG' | 'INVALID_TYPE' };

/** Parola politikası doğrulaması (server-side, spec §6.2). */
export function validatePasswordPolicy(password: unknown): PasswordPolicyResult {
  if (typeof password !== 'string') return { ok: false, reason: 'INVALID_TYPE' };
  if (password.length < PASSWORD_MIN_LENGTH) return { ok: false, reason: 'TOO_SHORT' };
  if (password.length > PASSWORD_MAX_LENGTH) return { ok: false, reason: 'TOO_LONG' };
  return { ok: true };
}

/** Parolayı Argon2id ile hash'ler. */
export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

/**
 * Parolayı süreye/veri sızıntısına karşı sabit zamanlı Argon2 verify ile
 * karşılaştırır. Kullanıcı numarasyonunu önlemek için kullanıcı BULUNAMADIĞI
 * durumlarda da çağrılmalıdır (bkz. `getDummyPasswordHash`).
 */
export function verifyPassword(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  return verify(passwordHash, password);
}

let dummyHashPromise: Promise<string> | null = null;

/**
 * Kullanıcı numarasyonu önleme (timing): kullanıcı yokken bu sabit hash
 * üzerinden dummy verify çalıştırılır, böylece "kullanıcı var/yok" yanıt
 * süreleri eşitlenir. Hash bir kez üretilir ve memoize edilir
 * (top-level await YOK: tsx/CJS seed uyumu).
 */
export function getDummyPasswordHash(): Promise<string> {
  dummyHashPromise ??= hashPassword('iznik-dummy-password-timing-equalizer');
  return dummyHashPromise;
}
