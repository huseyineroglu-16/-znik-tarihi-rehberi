import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * §21.2 Authorization — ROL × ENDPOINT MATRİS tablo testi.
 *
 * Mevcut dosyalar rol kontrollerini endpoint bazlı dağınık doğruluyor;
 * bu dosya spec §5.1/§5.2 rol matrisinin TÜM sınırlarını TEK tabloda
 * kanıtlar (regresyon matrisi — bir rol listesi değiştiğinde burada görünür).
 *
 * Rol kümeleri kanonik `admin/__shared__/roles.ts` beyanından gelir;
 * yetki KONTROLÜ her endpoint'te kanonik requireRole ile yapılır.
 */

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    site: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn() },
    place: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn() },
    city: { findUnique: vi.fn() },
    mapModel3D: { findUnique: vi.fn(), update: vi.fn() },
    analyticsEvent: { count: vi.fn(), groupBy: vi.fn() },
    adminSession: { findUnique: vi.fn(), update: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn(), findMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import type { AdminRole } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { GET as listSites, POST as createSite } from '@/app/api/admin/sites/route';
import { PATCH as patchSite } from '@/app/api/admin/sites/[id]/route';
import { GET as listPlaces, POST as createPlace } from '@/app/api/admin/places/route';
import { GET as analyticsSummary } from '@/app/api/admin/analytics/summary/route';
import { POST as publishMedia } from '@/app/api/admin/media/[type]/[id]/publish/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import {
  buildSessionRecord,
  makeAdminGetRequest,
  makeAdminRequest,
  routeCtx,
} from './helpers';

const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);
const accessFindMany = vi.mocked(prisma.adminUserCityAccess.findMany);
const auditCreate = vi.mocked(prisma.auditLog.create);
const siteFindUnique = vi.mocked(prisma.site.findUnique);
const siteFindMany = vi.mocked(prisma.site.findMany);
const siteCount = vi.mocked(prisma.site.count);
const siteCreate = vi.mocked(prisma.site.create);
const siteUpdate = vi.mocked(prisma.site.update);
const placeFindUnique = vi.mocked(prisma.place.findUnique);
const placeFindMany = vi.mocked(prisma.place.findMany);
const placeCount = vi.mocked(prisma.place.count);
const placeCreate = vi.mocked(prisma.place.create);
const cityFindUnique = vi.mocked(prisma.city.findUnique);
const mapModelFindUnique = vi.mocked(prisma.mapModel3D.findUnique);
const mapModelUpdate = vi.mocked(prisma.mapModel3D.update);
const eventCount = vi.mocked(prisma.analyticsEvent.count);
const eventGroupBy = vi.mocked(prisma.analyticsEvent.groupBy);

const CITY_ID = '11111111-1111-4111-8111-111111111111';
const SITE_ID = '22222222-2222-4222-8222-222222222222';
const MODEL_ID = '33333333-3333-4333-8333-333333333333';

const CITY_BBOX = { west: 29.6, south: 40.35, east: 29.8, north: 40.5 };

const JSON_HEADERS = { 'content-type': 'application/json' };

function siteRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: SITE_ID,
    cityId: CITY_ID,
    slug: 'ayasofya',
    name: { tr: 'Ayasofya', en: 'Hagia Sophia' },
    alternativeNames: [],
    category: 'mosque',
    periods: ['ottoman'],
    shortDescription: { tr: 'Kısa' } as object,
    longDescription: null,
    story: null,
    childDescription: null,
    lat: 40.44,
    lng: 29.72,
    address: null,
    visitDurationMin: null,
    openingHours: null,
    accessibility: null,
    restorationStatus: 'NONE',
    priority: 0,
    featured: false,
    published: false,
    publishedAt: null,
    metaTitle: null,
    metaDescription: null,
    coverImage: null,
    gallery: [],
    deletedAt: null,
    ...overrides,
  };
}

/** Rolü değiştirir (stateful mock — her çağrı güncel rolü döndürür). */
function setRole(role: AdminRole): void {
  sessionFindUnique.mockResolvedValue(buildSessionRecord({ role }) as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimitStoreForTests();
  auditCreate.mockResolvedValue({} as never);
  sessionUpdate.mockResolvedValue({} as never);
  cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
  accessFindMany.mockResolvedValue([{ cityId: CITY_ID }] as never);
  cityFindUnique.mockResolvedValue({
    id: CITY_ID,
    slug: 'iznik',
    boundingBox: CITY_BBOX,
  } as never);
  // id sorgusu → kayıt; cityId_slug çakışma sorgusu → null (yeni slug serbest).
  siteFindUnique.mockImplementation((async (args: unknown) => {
    const { where } = args as { where: Record<string, unknown> };
    return 'id' in where ? (siteRecord() as never) : (null as never);
  }) as never);
  siteFindMany.mockResolvedValue([] as never);
  siteCount.mockResolvedValue(0 as never);
  siteCreate.mockResolvedValue({ id: 'site-new', slug: 'yeni-eser' } as never);
  siteUpdate.mockResolvedValue({} as never);
  placeFindUnique.mockResolvedValue(null as never);
  placeFindMany.mockResolvedValue([] as never);
  placeCount.mockResolvedValue(0 as never);
  placeCreate.mockResolvedValue({ id: 'place-new', slug: 'yeni-mekan' } as never);
  mapModelFindUnique.mockResolvedValue({
    id: MODEL_ID,
    cityId: CITY_ID,
    published: false,
    publishedAt: null,
    malwareScanStatus: 'CLEAN',
    moderationStatus: 'APPROVED',
    glbUrl: 'quarantine://2026/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.glb',
    lowGlbUrl: null,
    posterUrl: 'quarantine://2026/aaaaaaaa-bbbb-4ccc-8ddd-ffffffffffff.jpg',
  } as never);
  mapModelUpdate.mockResolvedValue({} as never);
  eventCount.mockResolvedValue(0 as never);
  eventGroupBy.mockResolvedValue([] as never);
  setRole('CONTENT_ADMIN');
});
afterEach(() => vi.restoreAllMocks());

// ───────────────────── Endpoint çağrıcıları ─────────────────────

const callSitesGet = () =>
  listSites(makeAdminGetRequest('/api/admin/sites'), routeCtx({})) as Promise<Response>;

const callSitesPost = () =>
  createSite(
    makeAdminRequest('/api/admin/sites', {
      body: JSON.stringify({
        cityId: CITY_ID,
        slug: 'yeni-eser',
        name: { tr: 'Yeni Eser', en: 'New Site' },
        category: 'mosque',
        lat: 40.44,
        lng: 29.72,
      }),
      headers: JSON_HEADERS,
    }),
    routeCtx({}),
  ) as Promise<Response>;

const callSitePatch = (body: Record<string, unknown>) =>
  patchSite(
    makeAdminRequest(`/api/admin/sites/${SITE_ID}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      headers: JSON_HEADERS,
    }),
    routeCtx({ id: SITE_ID }),
  ) as Promise<Response>;

const callPlacesGet = () =>
  listPlaces(makeAdminGetRequest('/api/admin/places'), routeCtx({})) as Promise<Response>;

const callPlacesPost = () =>
  createPlace(
    makeAdminRequest('/api/admin/places', {
      body: JSON.stringify({
        cityId: CITY_ID,
        slug: 'yeni-mekan',
        name: { tr: 'Yeni Mekan', en: 'New Place' },
        category: 'restaurant',
        lat: 40.44,
        lng: 29.72,
      }),
      headers: JSON_HEADERS,
    }),
    routeCtx({}),
  ) as Promise<Response>;

const callAnalyticsGet = () =>
  analyticsSummary(makeAdminGetRequest('/api/admin/analytics/summary'), {
    params: Promise.resolve({}),
  }) as Promise<Response>;

const callMediaPublish = () =>
  publishMedia(
    makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`),
    routeCtx({ type: 'map_model', id: MODEL_ID }),
  ) as Promise<Response>;

// ───────────────────── Matris ─────────────────────

describe('§21.2 rol × endpoint matrisi (spec §5.1/§5.2 — default deny)', () => {
  // VIEWER: okuma yüzeyleri açık, TÜM mutasyonlar 403.
  it.each([
    ['POST /api/admin/sites', callSitesPost],
    ['PATCH /api/admin/sites/{id}', () => callSitePatch({ name: { tr: 'X' } })],
    ['POST /api/admin/places', callPlacesPost],
    ['POST /api/admin/media/.../publish', callMediaPublish],
  ])('VIEWER → %s → 403', async (_label, call) => {
    setRole('VIEWER');
    const response = await call();
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('VIEWER okuma yüzeyini kullanabilir: GET sites 200 (yalnız okuma)', async () => {
    setRole('VIEWER');
    expect((await callSitesGet()).status).toBe(200);
  });

  // ANALYST: yalnız analytics; içerik yüzeyinden tamamen yalıtılmış.
  it('ANALYST → GET analytics 200 + içerik mutasyonu 403 + sites GET 403', async () => {
    setRole('ANALYST');
    expect((await callAnalyticsGet()).status).toBe(200);

    const mutation = await callSitesPost();
    expect(mutation.status).toBe(403);

    const sitesRead = await callSitesGet();
    expect(sitesRead.status).toBe(403);
  });

  // EDITOR: içerik yazar; publish AYRI yetki (§5.2).
  it('EDITOR → sites POST 201; publish=true PATCH 403; media publish 403', async () => {
    setRole('EDITOR');
    expect((await callSitesPost()).status).toBe(201);

    const publishPatch = await callSitePatch({ published: true });
    expect(publishPatch.status).toBe(403);
    expect(siteUpdate).not.toHaveBeenCalled();

    expect((await callMediaPublish()).status).toBe(403);
  });

  // TRANSLATOR: yalnız çeviri alanları (SITE_TRANSLATOR_FIELDS).
  it('TRANSLATOR → çeviri alanı PATCH 200; lat PATCH 403; sites POST 403', async () => {
    setRole('TRANSLATOR');

    const translation = await callSitePatch({
      name: { tr: 'Ayasofya Müzesi', en: 'Hagia Sophia Museum' },
    });
    expect(translation.status).toBe(200);

    // İkinci PATCH'in iddiası birinci çağrının update'ini saymasın.
    siteUpdate.mockClear();
    const nonTranslation = await callSitePatch({ lat: 40.45 });
    expect(nonTranslation.status).toBe(403);
    expect(siteUpdate).not.toHaveBeenCalled();

    expect((await callSitesPost()).status).toBe(403);
  });

  // SPONSOR_MANAGER: mekan yüzeyi onun; tarihi eser yüzeyi DEĞİL (§21.2).
  it('SPONSOR_MANAGER → sites GET 403 + sites POST 403; places GET 200 + POST 201', async () => {
    setRole('SPONSOR_MANAGER');

    const sitesRead = await callSitesGet();
    expect(sitesRead.status).toBe(403);
    expect((await callSitesPost()).status).toBe(403);

    expect((await callPlacesGet()).status).toBe(200);
    expect((await callPlacesPost()).status).toBe(201);
  });

  // CONTENT_ADMIN: publish dahil içerik yönetimi.
  it('CONTENT_ADMIN → publish=true PATCH 200 (publish audit ile)', async () => {
    setRole('CONTENT_ADMIN');
    const response = await callSitePatch({ published: true });
    expect(response.status).toBe(200);
    const actions = auditCreate.mock.calls.map(
      (c) => (c[0].data as { action: string }).action,
    );
    expect(actions).toContain('publish');
  });

  // cityAccess: rol uygun OLSA BİLE şehir erişimi yoksa 403.
  it('CONTENT_ADMIN + cityAccess DIŞI → sites POST 403 FORBIDDEN_CITY', async () => {
    cityAccessFindUnique.mockResolvedValue(null as never);
    const response = await callSitesPost();
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN_CITY');
    expect(siteCreate).not.toHaveBeenCalled();
  });

  // Public (oturumsuz) kullanıcı: admin API yüzeyine sızmaz.
  it('oturumsuz public kullanıcı → tüm admin endpoint\'leri 401', async () => {
    const noSessionSites = await listSites(
      makeAdminGetRequest('/api/admin/sites', { session: false }),
      routeCtx({}),
    );
    expect(noSessionSites.status).toBe(401);

    const noSessionAnalytics = await analyticsSummary(
      makeAdminGetRequest('/api/admin/analytics/summary', { session: false }),
      { params: Promise.resolve({}) },
    );
    expect(noSessionAnalytics.status).toBe(401);

    const noSessionPublish = await publishMedia(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`, { session: false }),
      routeCtx({ type: 'map_model', id: MODEL_ID }),
    );
    expect(noSessionPublish.status).toBe(401);
  });
});
