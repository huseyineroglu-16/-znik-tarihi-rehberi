import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_API,
  ADMIN_MEDIA_ACTIONS,
  ADMIN_MEDIA_TYPES,
  withPagination,
} from '../endpoints';

/**
 * Endpoint ↔ backend route dosyası sözleşme testi (görev kabul kriteri 3;
 * spec §8.4 "fetch katmanını izole tut").
 *
 * ADMIN_API'deki HER MEVCUT uç diskte gerçek bir route.ts dosyasına
 * çözümlenmelidir. Backend'de HENÜZ YAZILMAMIŞ uçlar PENDING setinde
 * belgelenir; backend o ucu yazdığında test DÜŞER ve endpoints.ts +
 * degrade UX'in güncellenmesi hatırlatılır (sözleşme iğneleme).
 */

const APP_ROOT = 'src/app';

/** endpoint anahtarı → beklenen route.ts (dinamik segmentler [id]/[type]). */
const EXPECTED_ROUTE_FILES: Record<string, string> = {
  logout: `${APP_ROOT}/api/admin/auth/logout/route.ts`,
  cities: `${APP_ROOT}/api/admin/cities/route.ts`,
  city: `${APP_ROOT}/api/admin/cities/[id]/route.ts`,
  sites: `${APP_ROOT}/api/admin/sites/route.ts`,
  site: `${APP_ROOT}/api/admin/sites/[id]/route.ts`,
  siteModels: `${APP_ROOT}/api/admin/sites/[id]/models/route.ts`,
  mapModels: `${APP_ROOT}/api/admin/map-models/route.ts`,
  audios: `${APP_ROOT}/api/admin/audios/route.ts`,
  mediaList: `${APP_ROOT}/api/admin/media/[type]/route.ts`,
  places: `${APP_ROOT}/api/admin/places/route.ts`,
  place: `${APP_ROOT}/api/admin/places/[id]/route.ts`,
  placeSponsorships: `${APP_ROOT}/api/admin/places/[id]/sponsorships/route.ts`,
  sponsorship: `${APP_ROOT}/api/admin/sponsorships/[id]/route.ts`,
  routes: `${APP_ROOT}/api/admin/routes/route.ts`,
  route: `${APP_ROOT}/api/admin/routes/[id]/route.ts`,
  qrGenerate: `${APP_ROOT}/api/admin/qr/generate/route.ts`,
  analyticsSummary: `${APP_ROOT}/api/admin/analytics/summary/route.ts`,
  auditLogs: `${APP_ROOT}/api/admin/audit-logs/route.ts`,
};

/** Backend'de HENÜZ YOK — ekranlar güvenli degrade durumunda. */
const PENDING_ROUTE_FILES: Record<string, string> = {};

function routePath(key: string): string {
  const entry = ADMIN_API as Record<string, unknown>;
  const value = entry[key];
  return typeof value === 'function' ? String((value as (id: string) => string)('x')) : String(value);
}

describe('ADMIN_API ↔ backend route dosyaları (§8.4 sözleşme)', () => {
  it('MEVCUT uçların her biri diskte gerçek route.ts dosyasına çözümlenir', () => {
    const missing = Object.entries(EXPECTED_ROUTE_FILES)
      .filter(([, file]) => !existsSync(resolve(process.cwd(), file)))
      .map(([key, file]) => `${key} → ${file}`);
    expect(missing, `route dosyası eksik: ${missing.join(', ')}`).toEqual([]);
  });

  it("PENDING uçlar hâlâ backend'de YOK (yazılınca endpoints + degrade UX güncellenmeli)", () => {
    const appeared = Object.entries(PENDING_ROUTE_FILES)
      .filter(([, file]) => existsSync(resolve(process.cwd(), file)))
      .map(([key, file]) => `${key} → ${file}`);
    expect(
      appeared,
      `PENDING uç backend'de yazıldı — endpoints.ts yorumlarını ve degrade UX'i güncelle: ${appeared.join(', ')}`,
    ).toEqual([]);
  });

  it('mediaAction: 3 tür × 4 eylem için yol şablonu doğru', () => {
    for (const type of ADMIN_MEDIA_TYPES) {
      for (const action of ADMIN_MEDIA_ACTIONS) {
        expect(ADMIN_API.mediaAction(type, 'abc', action)).toBe(
          `/api/admin/media/${type}/abc/${action}`,
        );
      }
    }
  });

  it('withPagination: page/pageSize sınırlandırması (§8.1 pageSize ≤ 100)', () => {
    expect(withPagination({}, 0, 500)).toBe('?page=1&pageSize=100');
    expect(withPagination({}, -3, 0)).toBe('?page=1&pageSize=1');
    expect(withPagination({ action: 'publish' }, 2, 20)).toBe(
      '?action=publish&page=2&pageSize=20',
    );
    expect(withPagination({ action: '' }, 1, 20)).toBe('?page=1&pageSize=20');
  });
});
