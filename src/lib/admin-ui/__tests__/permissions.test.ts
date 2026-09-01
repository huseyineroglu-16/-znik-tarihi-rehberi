import { describe, expect, it } from 'vitest';
import {
  canDeleteRoutes,
  canEditRouteMetadata,
  canEditRouteTranslations,
  canEditSiteMetadata,
  canEditSiteTranslations,
  canManageCities,
  canManagePlaces,
  canManageSponsorships,
  canMutateAnything,
  canPublishMedia,
  canPublishRoutes,
  canPublishSites,
  canReviewMedia,
  canUploadMedia,
  canViewAnalytics,
  canViewAuditLogs,
  canViewUsers,
} from '../permissions';

/**
 * Admin UI yetenek matrisi testleri (spec §5.1, §5.2, §21.2; görev kabul
 * kriteri 3).
 *
 *  - Sponsor Manager tarihi eser yüzeylerinde HİÇBİR mutasyon yetkisi yok
 *  - Viewer/Analyst HİÇBİR mutasyon yapamaz (menü VE buton katmanı)
 *  - Editor publish EDEMEZ (separation of duties §5.2)
 *  - Translator yalnızca çeviri alanları
 *
 * ⚠ Bu matris UX'tir: `false` yalnızca buton gizler; asıl zorlama her
 * API isteğinde sunucuda kanonik requireRole iledir (spec §6.3).
 */

const ALL_ROLES = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'EDITOR',
  'TRANSLATOR',
  'SPONSOR_MANAGER',
  'ANALYST',
  'VIEWER',
] as const;

describe('canMutateAnything — salt-okunur roller (§21.2)', () => {
  it('VIEWER ve ANALYST hiçbir mutasyon yetkisine sahip DEĞİL', () => {
    expect(canMutateAnything('VIEWER')).toBe(false);
    expect(canMutateAnything('ANALYST')).toBe(false);
  });

  it('diğer tüm roller en az bir mutasyon yüzeyine sahiptir', () => {
    for (const role of ALL_ROLES) {
      if (role === 'VIEWER' || role === 'ANALYST') continue;
      expect(canMutateAnything(role)).toBe(true);
    }
  });
});

describe('Sponsor Manager — yalnızca mekan & sponsorluk (§5.1/§21.2)', () => {
  it('mekan/sponsorluk yönetebilir', () => {
    expect(canManagePlaces('SPONSOR_MANAGER')).toBe(true);
    expect(canManageSponsorships('SPONSOR_MANAGER')).toBe(true);
  });

  it('tarihi eser içeriklerinde ve medyada HİÇBİR yetkisi yok', () => {
    expect(canEditSiteMetadata('SPONSOR_MANAGER')).toBe(false);
    expect(canEditSiteTranslations('SPONSOR_MANAGER')).toBe(false);
    expect(canPublishSites('SPONSOR_MANAGER')).toBe(false);
    expect(canUploadMedia('SPONSOR_MANAGER')).toBe(false);
    expect(canReviewMedia('SPONSOR_MANAGER')).toBe(false);
    expect(canPublishMedia('SPONSOR_MANAGER')).toBe(false);
  });
});

describe('separation of duties — Editor publish edemez (§5.2)', () => {
  it('Editor eser metadata düzenler AMA publish edemez', () => {
    expect(canEditSiteMetadata('EDITOR')).toBe(true);
    expect(canEditSiteTranslations('EDITOR')).toBe(true);
    expect(canPublishSites('EDITOR')).toBe(false);
  });

  it('Editor medya yükleyemez/onaylayamaz (upload sözleşmesi §8.4)', () => {
    expect(canUploadMedia('EDITOR')).toBe(false);
    expect(canReviewMedia('EDITOR')).toBe(false);
    expect(canPublishMedia('EDITOR')).toBe(false);
  });

  it('publish yetkisi yalnızca SUPER_ADMIN + CONTENT_ADMIN', () => {
    for (const role of ALL_ROLES) {
      const expected = role === 'SUPER_ADMIN' || role === 'CONTENT_ADMIN';
      expect(canPublishSites(role), `${role} canPublishSites`).toBe(expected);
      expect(canPublishMedia(role), `${role} canPublishMedia`).toBe(expected);
    }
  });
});

describe('Translator — yalnızca çeviri alanları (§5.1)', () => {
  it('çeviri düzenleyebilir; metadata/publish/upload edemez', () => {
    expect(canEditSiteTranslations('TRANSLATOR')).toBe(true);
    expect(canEditSiteMetadata('TRANSLATOR')).toBe(false);
    expect(canPublishSites('TRANSLATOR')).toBe(false);
    expect(canUploadMedia('TRANSLATOR')).toBe(false);
    expect(canManagePlaces('TRANSLATOR')).toBe(false);
  });
});

describe('rota yetenekleri — ROUTE_*_ROLES aynası (§5.1/§5.2/§21.2)', () => {
  it('metadata düzenleme: SUPER_ADMIN + CONTENT_ADMIN + EDITOR (ROUTE_WRITE_ROLES)', () => {
    expect(canEditRouteMetadata('SUPER_ADMIN')).toBe(true);
    expect(canEditRouteMetadata('CONTENT_ADMIN')).toBe(true);
    expect(canEditRouteMetadata('EDITOR')).toBe(true);
  });

  it('metadata düzenleme RED: TRANSLATOR/SPONSOR_MANAGER/ANALYST/VIEWER', () => {
    expect(canEditRouteMetadata('TRANSLATOR')).toBe(false);
    expect(canEditRouteMetadata('SPONSOR_MANAGER')).toBe(false);
    expect(canEditRouteMetadata('ANALYST')).toBe(false);
    expect(canEditRouteMetadata('VIEWER')).toBe(false);
  });

  it('çeviri düzenleme: metadata rolleri + TRANSLATOR (§21.2 name/description)', () => {
    expect(canEditRouteTranslations('SUPER_ADMIN')).toBe(true);
    expect(canEditRouteTranslations('CONTENT_ADMIN')).toBe(true);
    expect(canEditRouteTranslations('EDITOR')).toBe(true);
    expect(canEditRouteTranslations('TRANSLATOR')).toBe(true);
    expect(canEditRouteTranslations('SPONSOR_MANAGER')).toBe(false);
    expect(canEditRouteTranslations('ANALYST')).toBe(false);
    expect(canEditRouteTranslations('VIEWER')).toBe(false);
  });

  it('publish: yalnız SUPER_ADMIN + CONTENT_ADMIN (§5.2 Editor publish edemez)', () => {
    expect(canPublishRoutes('EDITOR')).toBe(false);
    for (const role of ALL_ROLES) {
      const expected = role === 'SUPER_ADMIN' || role === 'CONTENT_ADMIN';
      expect(canPublishRoutes(role), `${role} canPublishRoutes`).toBe(expected);
    }
  });

  it('silme: yalnız SUPER_ADMIN + CONTENT_ADMIN (ROUTE_DELETE_ROLES — Editor silemez)', () => {
    expect(canDeleteRoutes('EDITOR')).toBe(false);
    expect(canDeleteRoutes('TRANSLATOR')).toBe(false);
    for (const role of ALL_ROLES) {
      const expected = role === 'SUPER_ADMIN' || role === 'CONTENT_ADMIN';
      expect(canDeleteRoutes(role), `${role} canDeleteRoutes`).toBe(expected);
    }
  });
});

describe('medya operatörleri — upload/onay/publish (§8.4, §10.4)', () => {
  it('upload/review/publish yalnızca SUPER_ADMIN + CONTENT_ADMIN', () => {
    for (const role of ALL_ROLES) {
      const expected = role === 'SUPER_ADMIN' || role === 'CONTENT_ADMIN';
      expect(canUploadMedia(role), `${role} canUploadMedia`).toBe(expected);
      expect(canReviewMedia(role), `${role} canReviewMedia`).toBe(expected);
    }
  });
});

describe('yönetim ekranları — default-deny görünürlük', () => {
  it('şehir yönetimi yalnızca SUPER_ADMIN', () => {
    expect(canManageCities('SUPER_ADMIN')).toBe(true);
    for (const role of ALL_ROLES.filter((r) => r !== 'SUPER_ADMIN')) {
      expect(canManageCities(role), `${role} canManageCities`).toBe(false);
    }
  });

  it('kullanıcılar ve audit log yalnızca SUPER_ADMIN (§5.2, §8.4)', () => {
    for (const role of ALL_ROLES.filter((r) => r !== 'SUPER_ADMIN')) {
      expect(canViewUsers(role), `${role} canViewUsers`).toBe(false);
      expect(canViewAuditLogs(role), `${role} canViewAuditLogs`).toBe(false);
    }
    expect(canViewUsers('SUPER_ADMIN')).toBe(true);
    expect(canViewAuditLogs('SUPER_ADMIN')).toBe(true);
  });

  it('analitik SUPER_ADMIN + ANALYST (read-only §5.1)', () => {
    expect(canViewAnalytics('ANALYST')).toBe(true);
    expect(canViewAnalytics('SUPER_ADMIN')).toBe(true);
    expect(canViewAnalytics('CONTENT_ADMIN')).toBe(false);
    expect(canViewAnalytics('VIEWER')).toBe(false);
  });
});
