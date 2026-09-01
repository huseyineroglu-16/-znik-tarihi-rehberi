import type { AdminRole } from '@prisma/client';

/**
 * Admin CRUD rol matrisleri (spec §5.1/§5.2 RBAC — default deny).
 *
 * Sahiplik: backend-api (admin API uygulaması); yetki KONTROLÜ kanonik
 * requireRole'da yapılır (auth-rbac) — bu dosya yalnızca endpoint başına
 * izin verilen rolleri beyan eder.
 */

/** Tüm admin rolleri (okuma yüzeyleri için geniş küme). */
export const ALL_ADMIN_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'EDITOR',
  'TRANSLATOR',
  'SPONSOR_MANAGER',
  'ANALYST',
  'VIEWER',
];

/** Şehir yönetimi — yalnızca Super Admin (§5.1 "şehir yönetimi"). */
export const CITY_WRITE_ROLES: readonly AdminRole[] = ['SUPER_ADMIN'];

/** Eser (Site) okuma — içerik rolleri + Viewer. SPONSOR_MANAGER ve ANALYST
 * eser yüzeyinden tamamen yalıtılmıştır (§5.1 "tarihi içerikleri değiştiremez";
 * §21.2 "Sponsor Manager sites 403"). */
export const SITE_READ_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'EDITOR',
  'TRANSLATOR',
  'VIEWER',
];

/** Eser (Site) yazma — Editor dahil (publish hariç; publish ayrı denetlenir). */
export const SITE_WRITE_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'EDITOR',
];

/** Eser (Site) silme — Editor silemez (§5.1 Editor yalnızca oluştur/düzenle). */
export const SITE_DELETE_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
];

/** Kategori okuma — içerik rolleri + Viewer. */
export const CATEGORY_READ_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'EDITOR',
  'TRANSLATOR',
  'ANALYST',
  'VIEWER',
];

/** Kategori yazma — Editor dahil. */
export const CATEGORY_WRITE_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'EDITOR',
];

/** Kategori silme — Editor silemez. */
export const CATEGORY_DELETE_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
];

/** TRANSLATOR'nın eser PATCH'inde dokunabileceği TEK alanlar (§21.2). */
export const SITE_TRANSLATOR_FIELDS: ReadonlySet<string> = new Set([
  'name',
  'shortDescription',
  'longDescription',
  'story',
  'childDescription',
  'metaTitle',
  'metaDescription',
]);

/** Mekan (Place) okuma. */
export const PLACE_READ_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'SPONSOR_MANAGER',
  'EDITOR',
  'TRANSLATOR',
  'VIEWER',
];

/** Mekan (Place) + sponsorluk yazma (§5.1 Sponsor Manager "mekan ve sponsorluk
 * yönetimi"; Content Admin "mekan yönetimi"). */
export const PLACE_WRITE_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'SPONSOR_MANAGER',
];

/** Mekan (Place) silme — place yönetimi Sponsor Manager yetkisindedir
 * (§5.1); soft delete + audit ile geri alınabilir (ADR-0009). */
export const PLACE_DELETE_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'SPONSOR_MANAGER',
];

/** Medya (site_model|map_model|audio) durum LİSTESİ okuma — moderasyon/
 * yayın yüzeyini görebilen roller (§5.4 "3D Model Yönetimi", §10.4).
 * Mutasyon (moderasyon/publish) ayrı kümelerle denetlenir. */
export const MEDIA_READ_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'VIEWER',
];

/** Rota (RouteTemplate) okuma. */
export const ROUTE_READ_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'EDITOR',
  'TRANSLATOR',
  'VIEWER',
];

/** Rota yazma — Editor dahil (publish ayrı denetlenir). */
export const ROUTE_WRITE_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'EDITOR',
];

/** Rota silme — Editor silemez (§5.1 Editor yalnızca oluştur/düzenle). */
export const ROUTE_DELETE_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
];

/** TRANSLATOR'nın rota PATCH'inde dokunabileceği alanlar (§21.2). */
export const ROUTE_TRANSLATOR_FIELDS: ReadonlySet<string> = new Set([
  'name',
  'description',
]);

/** QR üretimi — içerik rolleri (state değiştirmez; auth + rate limit yeter,
 * spec §8.4). */
export const QR_GENERATE_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'EDITOR',
  'TRANSLATOR',
];

/** Analitik özet — read-only roller (§5.1 Analyst; §5.4 dashboard). */
export const ANALYTICS_READ_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'ANALYST',
];

/** Audit log — yalnızca Super Admin (§8.4 "privileged role"). */
export const AUDIT_READ_ROLES: readonly AdminRole[] = ['SUPER_ADMIN'];

/** Moderasyon (approve/reject) — separation of duties (§5.2). */
export const MODERATION_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
];

/** Publish yetkisi (§5.2 "Editor publish edemez"). */
export const PUBLISH_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
];
