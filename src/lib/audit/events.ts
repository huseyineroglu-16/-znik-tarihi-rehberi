/**
 * Kanonik audit action isim sabitleri — TEK kaynak (spec §5.4/§17.1).
 *
 * Sahiplik: audit-logging (AGENTS.md §4). Başka modüller bu sabitleri
 * import eder; yerel action isim listesi/fork YASAK. `login_failed` gibi
 * alias YOKTUR — her olayın tek kanonik adı vardır.
 */

export const AUDIT_ACTIONS = {
  /** Başarılı admin girişi (spec §17.1) */
  LOGIN: 'login',
  /** Admin çıkışı */
  LOGOUT: 'logout',
  /** Kayıt oluşturma (eser, şehir, ses, model, kullanıcı, ...) */
  CREATE: 'create',
  /** Kayıt güncelleme */
  UPDATE: 'update',
  /** Kayıt silme (soft/audit'li delete dahil, spec §5.4) */
  DELETE: 'delete',
  /** Yayına alma */
  PUBLISH: 'publish',
  /** Yayından çıkarma */
  UNPUBLISH: 'unpublish',
  /** Dosya yükleme (upload pipeline sonuçları) */
  FILE_UPLOAD: 'file_upload',
  /** Sponsorluk değişikliği (spec §5.4/§17.1) */
  SPONSORSHIP_CHANGE: 'sponsorship_change',
  /** Rol değişikliği (spec §5.4/§17.1) */
  ROLE_CHANGE: 'role_change',
  /** Sistem/ayar değişikliği (spec §17.1) */
  SETTING_CHANGE: 'setting_change',
  /** Başarısız giriş denemesi (spec §17.1) */
  FAILED_LOGIN: 'failed_login',
  /** Parola sıfırlama (talep ve tüketim — spec §6.2 tek kullanımlık token) */
  PASSWORD_RESET: 'password_reset',
  /** Yetkilendirme reddi (spec §17.1) */
  FAILED_AUTHORIZATION: 'failed_authorization',
  /** Rate limit bloğu (spec §17.1) */
  RATE_LIMIT_BLOCK: 'rate_limit_block',
  /** Malware/security tarama başarısızlığı (spec §17.1) */
  SECURITY_SCAN_FAILURE: 'security_scan_failure',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

/** Kanonik action değerleri kümesi — runtime doğrulama için. */
export const AUDIT_ACTION_VALUES: ReadonlySet<string> = new Set(
  Object.values(AUDIT_ACTIONS),
);

/** Değerin kanonik action olup olmadığını döner (runtime whitelist). */
export function isAuditAction(value: unknown): value is AuditAction {
  return typeof value === 'string' && AUDIT_ACTION_VALUES.has(value);
}
