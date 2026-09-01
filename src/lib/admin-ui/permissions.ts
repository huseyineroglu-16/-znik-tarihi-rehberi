import type { AdminRole } from '@prisma/client';

/**
 * Admin UI yetenek matrisi (spec §5.1, §5.2, §21.2) — admin-frontend.
 *
 * ⚠ GÜVENLİK NOTU: Bu matris YALNIZCA buton/giriş görünürlüğünü (UX)
 * belirler. Sunucu, her istekte kanonik requireRole ile AYRI ve BAĞLAYICI
 * kontrol yapar (src/lib/auth/requireRole.ts). Buradaki bir `true` yetki
 * vermez; `false` ise yalnızca butonu gizler — koruma sunucudadır.
 *
 * Matris, mevcut API sözleşmelerinin rol whitelist'leriyle hizalanır:
 *  - upload/publish: requireRole(['CONTENT_ADMIN','SUPER_ADMIN'])
 *    (map-models, audios, sites/{id}/models, media publish — §8.4)
 *  - Editor publish EDEMEZ (§5.2 separation of duties)
 *  - Translator yalnızca çeviri alanları (§5.1)
 *  - Sponsor Manager tarihi eser içeriklerini değiştiremez (§5.1/§21.2)
 *  - Viewer/Analyst HİÇBİR mutasyon yapamaz (§5.1)
 */

const SITE_AUTHORS: readonly AdminRole[] = ['SUPER_ADMIN', 'CONTENT_ADMIN', 'EDITOR'];
const ROUTE_AUTHORS: readonly AdminRole[] = ['SUPER_ADMIN', 'CONTENT_ADMIN', 'EDITOR'];
const PUBLISHERS: readonly AdminRole[] = ['SUPER_ADMIN', 'CONTENT_ADMIN'];
const MEDIA_OPERATORS: readonly AdminRole[] = ['SUPER_ADMIN', 'CONTENT_ADMIN'];
const PLACE_MANAGERS: readonly AdminRole[] = ['SUPER_ADMIN', 'CONTENT_ADMIN', 'SPONSOR_MANAGER'];

function has(role: AdminRole, allowed: readonly AdminRole[]): boolean {
  return allowed.includes(role);
}

/** Şehir yönetimi (§5.1 Super Admin). */
export function canManageCities(role: AdminRole): boolean {
  return role === 'SUPER_ADMIN';
}

/** Eser oluşturma/düzenleme — çeviri DIŞI alanlar (§5.1). */
export function canEditSiteMetadata(role: AdminRole): boolean {
  return has(role, SITE_AUTHORS);
}

/**
 * Eser çeviri alanlarını düzenleyebilir (§5.1 Translator dahil).
 * Translator için formdaki diğer alanlar disabled olur (UX; sunucu
 * translation-dışı değişikliği reddeder — §21.2).
 */
export function canEditSiteTranslations(role: AdminRole): boolean {
  return has(role, [...SITE_AUTHORS, 'TRANSLATOR']);
}

/** Eser publish/unpublish (§5.2: Editor publish edemez). */
export function canPublishSites(role: AdminRole): boolean {
  return has(role, PUBLISHERS);
}

/** Eser silme (soft-delete). */
export function canDeleteSites(role: AdminRole): boolean {
  return has(role, ['SUPER_ADMIN', 'CONTENT_ADMIN']);
}

/**
 * Rota (RouteTemplate) oluşturma/düzenleme — çeviri DIŞI alanlar
 * (§5.4 "Rota Yönetimi"; ROUTE_WRITE_ROLES aynası: Editor dahil).
 */
export function canEditRouteMetadata(role: AdminRole): boolean {
  return has(role, ROUTE_AUTHORS);
}

/**
 * Rota çeviri alanlarını düzenleyebilir (§21.2 ROUTE_TRANSLATOR_FIELDS:
 * yalnız name/description). Translator için formdaki diğer alanlar
 * (duraklar dahil) disabled olur; sunucu translation-dışı değişikliği
 * reddeder ve FAILED_AUTHORIZATION audit yazar.
 */
export function canEditRouteTranslations(role: AdminRole): boolean {
  return has(role, [...ROUTE_AUTHORS, 'TRANSLATOR']);
}

/** Rota publish/unpublish (§5.2: Editor publish edemez; PUBLISH_ROLES). */
export function canPublishRoutes(role: AdminRole): boolean {
  return has(role, PUBLISHERS);
}

/** Rota silme (ROUTE_DELETE_ROLES — Editor silemez, §5.1). */
export function canDeleteRoutes(role: AdminRole): boolean {
  return has(role, ['SUPER_ADMIN', 'CONTENT_ADMIN']);
}

/** Kategori oluşturma/düzenleme. */
export function canEditCategories(role: AdminRole): boolean {
  return has(role, ['SUPER_ADMIN', 'CONTENT_ADMIN', 'EDITOR']);
}

/** Kategori silme (soft-delete). */
export function canDeleteCategories(role: AdminRole): boolean {
  return has(role, ['SUPER_ADMIN', 'CONTENT_ADMIN']);
}

/** Medya (model/ses) yükleme — §8.4 upload sözleşmesi. */
export function canUploadMedia(role: AdminRole): boolean {
  return has(role, MEDIA_OPERATORS);
}

/** Medya onay/ret (moderasyon — publish-gate APPROVED gereksinimi, §10.4). */
export function canReviewMedia(role: AdminRole): boolean {
  return has(role, MEDIA_OPERATORS);
}

/** Medya publish/unpublish (§5.2 separation of duties). */
export function canPublishMedia(role: AdminRole): boolean {
  return has(role, MEDIA_OPERATORS);
}

/** Mekan oluşturma/düzenleme (§5.1 Sponsor Manager dahil). */
export function canManagePlaces(role: AdminRole): boolean {
  return has(role, PLACE_MANAGERS);
}

/** Sponsorluk oluşturma/düzenleme (§5.4 kurallarıyla). */
export function canManageSponsorships(role: AdminRole): boolean {
  return has(role, PLACE_MANAGERS);
}

/** Kullanıcılar & Roller ekranı (§5.2 yalnızca Super Admin). */
export function canViewUsers(role: AdminRole): boolean {
  return role === 'SUPER_ADMIN';
}

/** Audit Log ekranı (§8.4 privileged role — v1'de Super Admin). */
export function canViewAuditLogs(role: AdminRole): boolean {
  return role === 'SUPER_ADMIN';
}

/** Analitik ekranı (§5.1 Analyst read-only). */
export function canViewAnalytics(role: AdminRole): boolean {
  return has(role, ['SUPER_ADMIN', 'ANALYST']);
}

/**
 * Rolün HİÇBİR mutasyon yetkisi var mı (§21.2 "Viewer mutation yapamaz",
 * "Analyst mutation yapamaz"). Menü/buton katmanında hızlı kontrol —
 * sunucu tarafının yerini ALMAZ.
 */
export function canMutateAnything(role: AdminRole): boolean {
  return (
    canEditSiteMetadata(role) ||
    canEditSiteTranslations(role) ||
    canUploadMedia(role) ||
    canManagePlaces(role)
  );
}
