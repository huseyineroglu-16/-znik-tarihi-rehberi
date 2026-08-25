import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    adminSession: { findUnique: vi.fn(), update: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn(), findMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { GET as listCities, POST as createCity } from '@/app/api/admin/cities/route';
import {
  GET as getCity,
  PATCH as patchCity,
  DELETE as deleteCity,
} from '@/app/api/admin/cities/[id]/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import {
  buildSessionRecord,
  makeAdminGetRequest,
  makeAdminRequest,
  routeCtx,
} from '../../__tests__/helpers';

const cityFindUnique = vi.mocked(prisma.city.findUnique);
const cityFindMany = vi.mocked(prisma.city.findMany);
const cityCount = vi.mocked(prisma.city.count);
const cityCreate = vi.mocked(prisma.city.create);
const cityUpdate = vi.mocked(prisma.city.update);
const cityDelete = vi.mocked(prisma.city.delete);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);
const accessFindMany = vi.mocked(prisma.adminUserCityAccess.findMany);
const auditCreate = vi.mocked(prisma.auditLog.create);

const CITY_ID = '11111111-1111-4111-8111-111111111111';

function cityRecord(o: Record<string, unknown> = {}) {
  return {
    id: CITY_ID,
    slug: 'iznik',
    name: { tr: 'İznik', en: 'Iznik' },
    country: 'Türkiye',
    centerLat: 40.44,
    centerLng: 29.72,
    defaultZoom: 15,
    boundingBox: { west: 29.6, south: 40.35, east: 29.8, north: 40.5 },
    supportedLangs: ['tr', 'en'],
    defaultLang: 'tr',
    coverImage: null,
    themeColor: null,
    published: true,
    publishedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...o,
  };
}

function validCreateBody(o: Record<string, unknown> = {}) {
  return JSON.stringify({
    slug: 'yeni-sehir',
    name: { tr: 'Yeni Şehir', en: 'New City' },
    country: 'Türkiye',
    centerLat: 40.0,
    centerLng: 30.0,
    boundingBox: { west: 29.9, south: 39.9, east: 30.1, north: 40.1 },
    supportedLangs: ['tr'],
    defaultLang: 'tr',
    ...o,
  });
}

const auditActions = () =>
  auditCreate.mock.calls.map((c) => c[0].data as { action: string; result: string; entityType: string });

const ID_CTX = routeCtx({ id: CITY_ID });

describe('GET/POST /api/admin/cities (spec §8.4, §5.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SUPER_ADMIN' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    accessFindMany.mockResolvedValue([{ cityId: CITY_ID }] as never);
    cityFindUnique.mockResolvedValue(null as never); // slug-çakışma varsayılanı: yok
    cityFindMany.mockResolvedValue([cityRecord()] as never);
    cityCount.mockResolvedValue(1 as never);
    cityCreate.mockResolvedValue({ id: 'city-new', slug: 'yeni-sehir' } as never);
    cityUpdate.mockResolvedValue({} as never);
    cityDelete.mockResolvedValue({} as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('GET: SUPER_ADMIN tüm şehirleri listeler + pagination', async () => {
    const response = await listCities(
      makeAdminRequest('/api/admin/cities?page=1&pageSize=10', { body: '', headers: {} }),
      routeCtx({}),
    );
    // makeAdminRequest POST üretir; GET metot kısıtına takılır → GET isteği kur
    expect(response.status).toBe(405);
  });

  it('GET (gerçek GET isteği): SUPER_ADMIN listeyi görür', async () => {
    const response = await listCities(
      makeAdminGetRequest('/api/admin/cities'),
      routeCtx({}),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { cities: unknown[]; pagination: { total: number } };
    expect(body.cities).toHaveLength(1);
    expect(body.pagination.total).toBe(1);
    expect(accessFindMany).not.toHaveBeenCalled(); // SUPER_ADMIN filtresiz
  });

  it('GET: SUPER_ADMIN dışı rol yalnız cityAccess kayıtlı şehirleri görür', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const response = await listCities(
      makeAdminGetRequest('/api/admin/cities'),
      routeCtx({}),
    );
    expect(response.status).toBe(200);
    expect(accessFindMany).toHaveBeenCalled();
    const where = cityFindMany.mock.calls[0]![0]!.where as { id?: { in: string[] } };
    expect(where.id?.in).toEqual([CITY_ID]);
  });

  it('POST: geçerli gövde → 201 + create audit', async () => {
    const response = await createCity(
      makeAdminRequest('/api/admin/cities', { body: validCreateBody(), headers: { 'content-type': 'application/json' } }),
      routeCtx({}),
    );
    expect(response.status).toBe(201);
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'create', entityType: 'city', result: 'success' }),
    );
  });

  it('POST: oturumsuz → 401', async () => {
    const response = await createCity(
      makeAdminRequest('/api/admin/cities', {
        body: validCreateBody(),
        session: false,
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(401);
    expect(cityCreate).not.toHaveBeenCalled();
  });

  it('POST: VIEWER mutasyon → 403 FORBIDDEN_ROLE (§21.2)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'VIEWER' }) as never);
    const response = await createCity(
      makeAdminRequest('/api/admin/cities', { body: validCreateBody(), headers: { 'content-type': 'application/json' } }),
      routeCtx({}),
    );
    expect(response.status).toBe(403);
    expect(cityCreate).not.toHaveBeenCalled();
  });

  it('POST: CSRF yok → 403', async () => {
    const response = await createCity(
      makeAdminRequest('/api/admin/cities', {
        body: validCreateBody(),
        csrf: 'missing',
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(403);
    expect(cityCreate).not.toHaveBeenCalled();
  });

  it('POST: geçersiz slug → 400', async () => {
    const response = await createCity(
      makeAdminRequest('/api/admin/cities', {
        body: validCreateBody({ slug: 'Invalid Slug!' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: rezerve slug (api) → 400', async () => {
    const response = await createCity(
      makeAdminRequest('/api/admin/cities', {
        body: validCreateBody({ slug: 'api' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: slug çakışması → 409', async () => {
    cityFindUnique.mockResolvedValue({ id: 'existing' } as never);
    const response = await createCity(
      makeAdminRequest('/api/admin/cities', { body: validCreateBody(), headers: { 'content-type': 'application/json' } }),
      routeCtx({}),
    );
    expect(response.status).toBe(409);
  });

  it('POST: javascript: coverImage → 400 (§9.5 şema reddi)', async () => {
    const response = await createCity(
      makeAdminRequest('/api/admin/cities', {
        body: validCreateBody({ coverImage: 'javascript:alert(1)' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: data:/file: coverImage → 400', async () => {
    for (const url of ['data:text/html;base64,PHNjcmlwdD4=', 'file:///etc/passwd']) {
      const response = await createCity(
        makeAdminRequest('/api/admin/cities', {
          body: validCreateBody({ coverImage: url }),
          headers: { 'content-type': 'application/json' },
        }),
        routeCtx({}),
      );
      expect(response.status).toBe(400);
    }
  });

  it('POST: bozuk boundingBox → 400', async () => {
    const response = await createCity(
      makeAdminRequest('/api/admin/cities', {
        body: validCreateBody({ boundingBox: { west: 30.1, south: 40.1, east: 29.9, north: 40.0 } }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: whitelist dışı dil → 400', async () => {
    const response = await createCity(
      makeAdminRequest('/api/admin/cities', {
        body: validCreateBody({ supportedLangs: ['tr', 'de'], defaultLang: 'de' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: bilinmeyen alan → 400 (§8.5)', async () => {
    const response = await createCity(
      makeAdminRequest('/api/admin/cities', {
        body: validCreateBody({ adminOnly: 'x' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: audit yazılamazsa kayıt SİLİNİR (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await createCity(
      makeAdminRequest('/api/admin/cities', { body: validCreateBody(), headers: { 'content-type': 'application/json' } }),
      routeCtx({}),
    );
    expect(response.status).toBe(500);
    expect(cityDelete).toHaveBeenCalledWith({ where: { id: 'city-new' } });
    consoleSpy.mockRestore();
  });
});

describe('GET/PATCH/DELETE /api/admin/cities/{id} (spec §8.4, §5.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SUPER_ADMIN' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    cityFindUnique.mockResolvedValue(cityRecord() as never);
    cityUpdate.mockResolvedValue({} as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('GET: cityAccess dışı rol → 403 FORBIDDEN_CITY (§21.2)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    cityAccessFindUnique.mockResolvedValue(null as never);
    const response = await getCity(
      makeAdminGetRequest(`/api/admin/cities/${CITY_ID}`),
      ID_CTX,
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN_CITY');
  });

  it('GET: oturumsuz → 401', async () => {
    const response = await getCity(
      makeAdminGetRequest(`/api/admin/cities/${CITY_ID}`, { session: false }),
      ID_CTX,
    );
    expect(response.status).toBe(401);
  });

  it('PATCH: published false→true geçişi → PUBLISH audit', async () => {
    cityFindUnique.mockResolvedValue(cityRecord({ published: false, publishedAt: null }) as never);
    const response = await patchCity(
      makeAdminRequest(`/api/admin/cities/${CITY_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ published: true }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(200);
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'publish', entityType: 'city', result: 'success' }),
    );
  });

  it('PATCH: slug çakışması → 409', async () => {
    cityFindUnique.mockResolvedValueOnce(cityRecord() as never) // loadCity
      .mockResolvedValueOnce({ id: 'other-city' } as never); // clash check
    const response = await patchCity(
      makeAdminRequest(`/api/admin/cities/${CITY_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'baska-sehir' }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(409);
  });

  it('PATCH: audit başarısız → rollback (§fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await patchCity(
      makeAdminRequest(`/api/admin/cities/${CITY_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ country: 'Turkey' }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(500);
    expect(cityUpdate).toHaveBeenCalledTimes(2); // update + rollback
    const rollback = cityUpdate.mock.calls[1]![0].data as Record<string, unknown>;
    expect(rollback.country).toBe('Türkiye');
    consoleSpy.mockRestore();
  });

  it('DELETE: soft-delete — published=false + delete audit (referans bütünlüğü)', async () => {
    const response = await deleteCity(
      makeAdminRequest(`/api/admin/cities/${CITY_ID}`, { method: 'DELETE', body: '' }),
      ID_CTX,
    );
    expect(response.status).toBe(200);
    const data = cityUpdate.mock.calls[0]![0].data as Record<string, unknown>;
    expect(data.published).toBe(false);
    expect(data.publishedAt).toBeNull();
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'delete', entityType: 'city', result: 'success' }),
    );
  });

  it('DELETE: audit başarısız → yayın durumuna rollback', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await deleteCity(
      makeAdminRequest(`/api/admin/cities/${CITY_ID}`, { method: 'DELETE', body: '' }),
      ID_CTX,
    );
    expect(response.status).toBe(500);
    expect(cityUpdate).toHaveBeenCalledTimes(2);
    const rollback = cityUpdate.mock.calls[1]![0].data as Record<string, unknown>;
    expect(rollback.published).toBe(true); // önceki duruma dönüş
    consoleSpy.mockRestore();
  });
});
