import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    siteModel: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), update: vi.fn() },
    mapModel3D: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), update: vi.fn() },
    audio: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), update: vi.fn() },
    adminSession: { findUnique: vi.fn(), update: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn(), findMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { GET as listMedia } from '@/app/api/admin/media/[type]/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import {
  buildSessionRecord,
  makeAdminGetRequest,
  routeCtx,
} from '../../../__tests__/helpers';

const siteModelFindMany = vi.mocked(prisma.siteModel.findMany);
const siteModelCount = vi.mocked(prisma.siteModel.count);
const audioFindMany = vi.mocked(prisma.audio.findMany);
const audioCount = vi.mocked(prisma.audio.count);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);
const accessFindMany = vi.mocked(prisma.adminUserCityAccess.findMany);
const auditCreate = vi.mocked(prisma.auditLog.create);

const CITY_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_CITY_ID = '22222222-2222-4222-8222-222222222222';
const SITE_ID = '33333333-3333-4333-8333-333333333333';

function mediaRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '44444444-4444-4444-8444-444444444444',
    cityId: CITY_ID,
    siteId: SITE_ID,
    name: { tr: 'Ayasofya Modeli', en: 'Hagia Sophia Model' },
    published: false,
    moderationStatus: 'PENDING',
    malwareScanStatus: 'CLEAN',
    fileChecksum: 'a'.repeat(64),
    createdAt: new Date('2026-01-02T00:00:00Z'),
    updatedAt: new Date('2026-01-03T00:00:00Z'),
    ...overrides,
  };
}

describe('GET /api/admin/media/[type] (spec §8.4, §5.4, §10.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'CONTENT_ADMIN' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    accessFindMany.mockResolvedValue([{ cityId: CITY_ID }] as never);
    siteModelFindMany.mockResolvedValue([mediaRow()] as never);
    siteModelCount.mockResolvedValue(1 as never);
    audioFindMany.mockResolvedValue([] as never);
    audioCount.mockResolvedValue(0 as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('200: { media, page, pageSize, totalPages } zarfı + gerekli alanlar', async () => {
    const response = await listMedia(
      makeAdminGetRequest('/api/admin/media/site_model'),
      routeCtx({ type: 'site_model' }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      media: Array<Record<string, unknown>>;
      page: number;
      pageSize: number;
      totalPages: number;
    };
    expect(body.page).toBe(1);
    expect(body.pageSize).toBe(20);
    expect(body.totalPages).toBe(1);
    expect(body.media).toHaveLength(1);
    expect(body.media[0]).toMatchObject({
      id: '44444444-4444-4444-8444-444444444444',
      type: 'site_model',
      cityId: CITY_ID,
      siteId: SITE_ID,
      moderationStatus: 'PENDING',
      malwareScanStatus: 'CLEAN',
      fileChecksum: 'a'.repeat(64),
    });
    // Zarf anahtarı `media` — admin-ui extractList sözleşmesi
    expect(Object.keys(body)).toContain('media');
  });

  it('select minimizasyonu: URL/metadata alanları SORGUDA YOK', async () => {
    await listMedia(makeAdminGetRequest('/api/admin/media/site_model'), routeCtx({ type: 'site_model' }));

    const select = siteModelFindMany.mock.calls[0]![0]!.select as Record<string, unknown>;
    expect(Object.keys(select).sort()).toEqual(
      [
        'cityId', 'createdAt', 'fileChecksum', 'id', 'malwareScanStatus',
        'moderationStatus', 'name', 'published', 'siteId', 'updatedAt',
      ].sort(),
    );
  });

  it('VIEWER okuyabilir (MEDIA_READ_ROLES); EDITOR 403; oturumsuz 401', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'VIEWER' }) as never);
    const viewerResponse = await listMedia(
      makeAdminGetRequest('/api/admin/media/audio'),
      routeCtx({ type: 'audio' }),
    );
    expect(viewerResponse.status).toBe(200);

    const callsBeforeDeniedAttempt = audioFindMany.mock.calls.length;
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const editorResponse = await listMedia(
      makeAdminGetRequest('/api/admin/media/audio'),
      routeCtx({ type: 'audio' }),
    );
    expect(editorResponse.status).toBe(403);
    // Yetkisiz denemede liste SIZMAZ (200 vakasındaki çağrı hariç artış yok)
    expect(audioFindMany.mock.calls.length).toBe(callsBeforeDeniedAttempt);

    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'VIEWER' }) as never);
    const unauthResponse = await listMedia(
      makeAdminGetRequest('/api/admin/media/audio', { session: false }),
      routeCtx({ type: 'audio' }),
    );
    expect(unauthResponse.status).toBe(401);
  });

  it('cityAccess: kapsamlı admin yalnız kendi şehirleri; SUPER_ADMIN hepsi', async () => {
    await listMedia(makeAdminGetRequest('/api/admin/media/site_model'), routeCtx({ type: 'site_model' }));
    const scopedWhere = siteModelFindMany.mock.calls[0]![0]!.where as Record<string, unknown>;
    expect(scopedWhere.cityId).toEqual({ in: [CITY_ID] });

    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SUPER_ADMIN' }) as never);
    await listMedia(makeAdminGetRequest('/api/admin/media/site_model'), routeCtx({ type: 'site_model' }));
    const superWhere = siteModelFindMany.mock.calls[1]![0]!.where as Record<string, unknown>;
    expect(superWhere.cityId).toBeUndefined();
  });

  it('cityAccess: explicit cityId kapsam dışı → 403 FORBIDDEN_CITY', async () => {
    const response = await listMedia(
      makeAdminGetRequest(`/api/admin/media/site_model?cityId=${OTHER_CITY_ID}`),
      routeCtx({ type: 'site_model' }),
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN_CITY');
    expect(siteModelFindMany).not.toHaveBeenCalled();
  });

  it('sayfalama: page/pageSize → skip/take; pageSize > 100 clamp', async () => {
    await listMedia(
      makeAdminGetRequest('/api/admin/media/site_model?page=2&pageSize=50'),
      routeCtx({ type: 'site_model' }),
    );
    expect(siteModelFindMany.mock.calls[0]![0]!.skip).toBe(50);
    expect(siteModelFindMany.mock.calls[0]![0]!.take).toBe(50);

    await listMedia(
      makeAdminGetRequest('/api/admin/media/site_model?page=1&pageSize=500'),
      routeCtx({ type: 'site_model' }),
    );
    expect(siteModelFindMany.mock.calls[1]![0]!.take).toBe(100);
  });

  it('filtre whitelist: geçerli durumlar where’e geçer', async () => {
    await listMedia(
      makeAdminGetRequest('/api/admin/media/site_model?moderationStatus=APPROVED&malwareScanStatus=CLEAN'),
      routeCtx({ type: 'site_model' }),
    );
    const where = siteModelFindMany.mock.calls[0]![0]!.where as Record<string, unknown>;
    expect(where.moderationStatus).toBe('APPROVED');
    expect(where.malwareScanStatus).toBe('CLEAN');
  });

  it.each([
    ['moderationStatus', 'APPROVEDD'],
    ['moderationStatus', 'approved'],
    ['malwareScanStatus', 'VIRUS'],
    ['malwareScanStatus', ''],
  ])('filtre whitelist dışı: %s=%s → 400', async (field, value) => {
    const response = await listMedia(
      makeAdminGetRequest(`/api/admin/media/site_model?${field}=${encodeURIComponent(value)}`),
      routeCtx({ type: 'site_model' }),
    );
    expect(response.status).toBe(400);
    expect(siteModelFindMany).not.toHaveBeenCalled();
  });

  it('bilinmeyen type → 400 (tip whitelist — media.ts TEK kaynak)', async () => {
    const response = await listMedia(
      makeAdminGetRequest('/api/admin/media/video'),
      routeCtx({ type: 'video' }),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(siteModelFindMany).not.toHaveBeenCalled();
  });

  it('audio: title alanı name olarak normalize edilir', async () => {
    audioFindMany.mockResolvedValue([
      mediaRow({ title: { tr: 'Sesli Rehber', en: 'Audio Guide' }, siteId: null, cityId: null }),
    ] as never);
    audioCount.mockResolvedValue(1 as never);

    const response = await listMedia(
      makeAdminGetRequest('/api/admin/media/audio'),
      routeCtx({ type: 'audio' }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { media: Array<Record<string, unknown>> };
    expect(body.media[0]!.name).toEqual({ tr: 'Sesli Rehber', en: 'Audio Guide' });
    expect(body.media[0]!.type).toBe('audio');
  });

  it('rate limit: adminRead kuralı — limit aşımında 429 + retry-after', async () => {
    process.env.RATE_LIMIT_ADMIN_READ_PER_MIN = '2';
    try {
      const first = await listMedia(
        makeAdminGetRequest('/api/admin/media/site_model'),
        routeCtx({ type: 'site_model' }),
      );
      const second = await listMedia(
        makeAdminGetRequest('/api/admin/media/site_model'),
        routeCtx({ type: 'site_model' }),
      );
      const third = await listMedia(
        makeAdminGetRequest('/api/admin/media/site_model'),
        routeCtx({ type: 'site_model' }),
      );
      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(third.status).toBe(429);
      expect(third.headers.get('retry-after')).not.toBeNull();
      const body = (await third.json()) as { error: { code: string } };
      expect(body.error.code).toBe('RATE_LIMITED');
    } finally {
      delete process.env.RATE_LIMIT_ADMIN_READ_PER_MIN;
    }
  });
});
