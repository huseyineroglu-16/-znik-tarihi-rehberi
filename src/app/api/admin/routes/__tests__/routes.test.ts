import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    routeTemplate: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    routeStop: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
    site: { findUnique: vi.fn(), findMany: vi.fn() },
    place: { findUnique: vi.fn(), findMany: vi.fn() },
    photoPoint: { findMany: vi.fn() },
    city: { findUnique: vi.fn() },
    adminSession: { findUnique: vi.fn(), update: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn(), findMany: vi.fn() },
    auditLog: { create: vi.fn() },
    // DELETE atomik silme (array form) — mock sırayla işletir.
    $transaction: vi.fn(),
  },
}));

import { prisma } from '@/lib/db/prisma';
import { GET as listRoutes, POST as createRoute } from '@/app/api/admin/routes/route';
import { GET as getRoute, PATCH as patchRoute, DELETE as deleteRoute } from '@/app/api/admin/routes/[id]/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import {
  buildSessionRecord,
  makeAdminGetRequest,
  makeAdminRequest,
  routeCtx,
} from '../../__tests__/helpers';

const routeFindUnique = vi.mocked(prisma.routeTemplate.findUnique);
const routeFindMany = vi.mocked(prisma.routeTemplate.findMany);
const routeCount = vi.mocked(prisma.routeTemplate.count);
const routeCreate = vi.mocked(prisma.routeTemplate.create);
const routeUpdate = vi.mocked(prisma.routeTemplate.update);
const routeDelete = vi.mocked(prisma.routeTemplate.delete);
const stopDeleteMany = vi.mocked(prisma.routeStop.deleteMany);
const stopCreateMany = vi.mocked(prisma.routeStop.createMany);
const siteFindMany = vi.mocked(prisma.site.findMany);
const placeFindMany = vi.mocked(prisma.place.findMany);
const photoPointFindMany = vi.mocked(prisma.photoPoint.findMany);
const cityFindUnique = vi.mocked(prisma.city.findUnique);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);
const accessFindMany = vi.mocked(prisma.adminUserCityAccess.findMany);
const auditCreate = vi.mocked(prisma.auditLog.create);
const prismaTransaction = vi.mocked(prisma.$transaction);

const CITY_ID = '11111111-1111-4111-8111-111111111111';
const ROUTE_ID = '55555555-5555-4555-8555-555555555555';
const SITE_ID = '22222222-2222-4222-8222-222222222222';
const PLACE_ID = '33333333-3333-4333-8333-333333333333';

const ROUTE_CREATED_AT = new Date('2026-01-01T00:00:00.000Z');
const ROUTE_UPDATED_AT = new Date('2026-06-15T12:00:00.000Z');

function validRouteBody(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    cityId: CITY_ID,
    slug: 'tarihi-merkez',
    name: { tr: 'Tarihi Merkez', en: 'Historic Center' },
    transport: 'walking',
    stops: [
      { siteId: SITE_ID, order: 0 },
      { placeId: PLACE_ID, order: 1, visitTimeMin: 30, note: { tr: 'Mola', en: 'Break' } },
    ],
    ...overrides,
  });
}

function routeRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: ROUTE_ID,
    cityId: CITY_ID,
    slug: 'tarihi-merkez',
    name: { tr: 'Tarihi Merkez' },
    description: { tr: 'Açıklama' },
    theme: null,
    transport: 'walking',
    durationMin: null,
    difficulty: null,
    accessible: false,
    featured: false,
    published: false,
    publishedAt: null,
    createdAt: ROUTE_CREATED_AT,
    updatedAt: ROUTE_UPDATED_AT,
    stops: [
      { id: 'stop-1', siteId: SITE_ID, placeId: null, photoPointId: null, order: 0, visitTimeMin: null, note: null },
    ],
    ...overrides,
  };
}

const auditEntries = () =>
  auditCreate.mock.calls.map((c) => c[0].data as { action: string; result: string; entityType: string });

const ID_CTX = routeCtx({ id: ROUTE_ID });

describe('GET/POST /api/admin/routes (spec §8.4, §5.4, §7.10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'CONTENT_ADMIN' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    accessFindMany.mockResolvedValue([{ cityId: CITY_ID }] as never);
    cityFindUnique.mockResolvedValue({ id: CITY_ID } as never);
    routeFindUnique.mockResolvedValue(null as never);
    routeFindMany.mockResolvedValue([] as never);
    routeCount.mockResolvedValue(0 as never);
    routeCreate.mockResolvedValue({ id: 'route-new', slug: 'tarihi-merkez' } as never);
    routeUpdate.mockResolvedValue({} as never);
    routeDelete.mockResolvedValue({} as never);
    stopDeleteMany.mockResolvedValue({ count: 0 } as never);
    stopCreateMany.mockResolvedValue({ count: 0 } as never);
    siteFindMany.mockResolvedValue([{ id: SITE_ID }] as never);
    placeFindMany.mockResolvedValue([{ id: PLACE_ID }] as never);
    photoPointFindMany.mockResolvedValue([] as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('GET: EDITOR rota listesini görür', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const response = await listRoutes(makeAdminGetRequest('/api/admin/routes'), routeCtx({}));
    expect(response.status).toBe(200);
  });

  it('GET: oturumsuz → 401', async () => {
    const response = await listRoutes(
      makeAdminGetRequest('/api/admin/routes', { session: false }),
      routeCtx({}),
    );
    expect(response.status).toBe(401);
  });

  it('GET: cityAccess kapsamı — kapsam dışı cityId → 403; liste where kapsamla sınırlı; geçersiz cityId → 400 (§21.2)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const OTHER_CITY_ID = '99999999-9999-4999-8999-999999999999';

    // Kapsam DIŞI şehir filtresi → 403; DB listesi SORGULANMAZ
    const forbiddenResponse = await listRoutes(
      makeAdminGetRequest(`/api/admin/routes?cityId=${OTHER_CITY_ID}`),
      routeCtx({}),
    );
    expect(forbiddenResponse.status).toBe(403);
    expect(routeFindMany).not.toHaveBeenCalled();

    // Geçersiz cityId biçimi → 400 (validateDbId)
    const invalidResponse = await listRoutes(
      makeAdminGetRequest('/api/admin/routes?cityId=not-an-id'),
      routeCtx({}),
    );
    expect(invalidResponse.status).toBe(400);

    // Filtresiz liste → where cityId IN (erişilen şehirler) — erişilmeyen
    // şehrin rotaları listeye SIZMAZ
    const scopedResponse = await listRoutes(
      makeAdminGetRequest('/api/admin/routes'),
      routeCtx({}),
    );
    expect(scopedResponse.status).toBe(200);
    expect(routeFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { cityId: { in: [CITY_ID] } } }),
    );
    expect(routeCount).toHaveBeenCalledWith(
      expect.objectContaining({ where: { cityId: { in: [CITY_ID] } } }),
    );
  });

  it('POST: geçerli gövde → 201 + create audit; duraklar doğrulandı', async () => {
    const response = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(201);
    expect(siteFindMany).toHaveBeenCalled(); // aynı-şehir kontrolü işledi
    expect(placeFindMany).toHaveBeenCalled();
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'create', entityType: 'route', result: 'success' }),
    );
    const data = routeCreate.mock.calls[0]![0]!.data as Record<string, unknown> & {
      stops?: { create: unknown[] };
    };
    expect(data.stops?.create).toHaveLength(2);
  });

  it('POST: transport whitelist dışı → 400', async () => {
    const response = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody({ transport: 'helicopter' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: duraklar farklı şehirde → 400 (§5.4 aynı şehir kuralı)', async () => {
    siteFindMany.mockResolvedValue([] as never); // site bu şehirde bulunamadı
    const response = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
    expect(routeCreate).not.toHaveBeenCalled();
  });

  it('POST: order ardışık değil → 400', async () => {
    const response = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody({
          stops: [
            { siteId: SITE_ID, order: 0 },
            { placeId: PLACE_ID, order: 5 },
          ],
        }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: durakta birden fazla referans → 400', async () => {
    const response = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody({
          stops: [{ siteId: SITE_ID, placeId: PLACE_ID, order: 0 }],
        }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: durakta hiç referans yok → 400', async () => {
    const response = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody({ stops: [{ order: 0 }] }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: durakta bilinmeyen alan → 400 (mass-assignment önleme)', async () => {
    const response = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody({
          stops: [{ siteId: SITE_ID, order: 0, boost: 100 }],
        }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: published=true + description YOK → 400 (§5.4)', async () => {
    const response = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody({ published: true }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: published=true + description VAR ama EDITOR → 403 (§5.2)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const response = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody({ published: true, description: { tr: 'Açıklama' } }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(403);
    expect(routeCreate).not.toHaveBeenCalled();
  });

  it('POST: published=true + description + CONTENT_ADMIN → 201', async () => {
    const response = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody({ published: true, description: { tr: 'Açıklama' } }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(201);
  });

  it('POST: rezerve slug (olustur) → 400', async () => {
    const response = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody({ slug: 'olustur' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: VIEWER → 403; oturumsuz → 401; CSRF yok → 403; cityAccess dışı → 403', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'VIEWER' }) as never);
    const viewerResponse = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(viewerResponse.status).toBe(403);

    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'CONTENT_ADMIN' }) as never);
    const unauthResponse = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody(),
        session: false,
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(unauthResponse.status).toBe(401);

    const csrfResponse = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody(),
        csrf: 'missing',
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(csrfResponse.status).toBe(403);

    cityAccessFindUnique.mockResolvedValue(null as never);
    const forbiddenResponse = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(forbiddenResponse.status).toBe(403);
    expect(routeCreate).not.toHaveBeenCalled();
  });

  it('POST: audit yazılamazsa duraklar + rota SİLİNİR (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await createRoute(
      makeAdminRequest('/api/admin/routes', {
        body: validRouteBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(500);
    expect(stopDeleteMany).toHaveBeenCalledWith({ where: { routeId: 'route-new' } });
    expect(routeDelete).toHaveBeenCalledWith({ where: { id: 'route-new' } });
    consoleSpy.mockRestore();
  });
});

describe('GET/PATCH /api/admin/routes/{id} (spec §8.4, §5.4, §7.10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'CONTENT_ADMIN' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    routeFindUnique.mockResolvedValue(routeRecord() as never);
    siteFindMany.mockResolvedValue([{ id: SITE_ID }] as never);
    placeFindMany.mockResolvedValue([{ id: PLACE_ID }] as never);
    photoPointFindMany.mockResolvedValue([] as never);
    routeUpdate.mockResolvedValue({} as never);
    stopDeleteMany.mockResolvedValue({ count: 0 } as never);
    stopCreateMany.mockResolvedValue({ count: 0 } as never);
    prismaTransaction.mockImplementation(
      (async (ops: Promise<unknown>[]) => Promise.all(ops)) as never,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it('GET: rota + duraklar döner', async () => {
    const response = await getRoute(makeAdminGetRequest(`/api/admin/routes/${ROUTE_ID}`), ID_CTX);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { route: { stops: unknown[] } };
    expect(body.route.stops).toHaveLength(1);
  });

  it('PATCH: TRANSLATOR yalnızca name/description → 200', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'TRANSLATOR' }) as never);
    const response = await patchRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ description: { tr: 'Güncel açıklama', en: 'Updated' } }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(200);
  });

  it('PATCH: §21.2 TRANSLATOR transport dokunarsa → 403 + failed_authorization', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'TRANSLATOR' }) as never);
    const response = await patchRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ transport: 'car' }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(403);
    expect(routeUpdate).not.toHaveBeenCalled();
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'failed_authorization', result: 'failure' }),
    );
  });

  it('PATCH: EDITOR publish edemez → 403 (§21.2)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const response = await patchRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ published: true }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(403);
    expect(routeUpdate).not.toHaveBeenCalled();
  });

  it('PATCH: description null iken published=true → 400 (§5.4 birleşik kontrol)', async () => {
    routeFindUnique.mockResolvedValue(routeRecord({ description: null }) as never);
    const response = await patchRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ published: true }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('PATCH: durak değiştirme — eski duraklar silinir, yenileri oluşur', async () => {
    const response = await patchRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({
          stops: [
            { siteId: SITE_ID, order: 0 },
            { placeId: PLACE_ID, order: 1 },
          ],
        }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(200);
    expect(stopDeleteMany).toHaveBeenCalledWith({ where: { routeId: ROUTE_ID } });
    expect(stopCreateMany).toHaveBeenCalledTimes(1);
    const data = stopCreateMany.mock.calls[0]![0]!.data as Array<Record<string, unknown>>;
    expect(data).toHaveLength(2);
    const updateAudit = auditEntries().find((entry) => entry.action === 'update');
    expect(updateAudit).toBeDefined();
  });

  it('PATCH: farklı şehirden durak → 400', async () => {
    siteFindMany.mockResolvedValue([] as never);
    const response = await patchRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ stops: [{ siteId: SITE_ID, order: 0 }] }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(400);
    expect(stopDeleteMany).not.toHaveBeenCalled();
  });

  it('PATCH: oturumsuz → 401; CSRF yok → 403', async () => {
    const unauthResponse = await patchRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ featured: true }),
        session: false,
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(unauthResponse.status).toBe(401);

    const csrfResponse = await patchRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ featured: true }),
        csrf: 'missing',
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(csrfResponse.status).toBe(403);
    expect(routeUpdate).not.toHaveBeenCalled();
  });

  it('PATCH: audit başarısız → alanlar + duraklar ROLLBACK (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await patchRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({
          featured: true,
          stops: [{ siteId: SITE_ID, order: 0 }],
        }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(500);
    // rollback: route alanları geri + eski duraklar yeniden oluşur
    expect(routeUpdate).toHaveBeenCalledTimes(2);
    expect(stopDeleteMany).toHaveBeenCalledTimes(2); // değiştirme + rollback temizliği
    expect(stopCreateMany).toHaveBeenCalledTimes(2); // yeni + eski durakların geri yüklenmesi
    consoleSpy.mockRestore();
  });
});

describe('DELETE /api/admin/routes/{id} (spec §8.4, §5.4, §7.10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SUPER_ADMIN' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    routeFindUnique.mockResolvedValue(routeRecord() as never);
    routeCreate.mockResolvedValue({} as never);
    routeUpdate.mockResolvedValue({} as never);
    routeDelete.mockResolvedValue({} as never);
    stopDeleteMany.mockResolvedValue({ count: 0 } as never);
    stopCreateMany.mockResolvedValue({ count: 0 } as never);
    // $transaction (array form): gerçek Prisma gibi operasyonları sırayla
    // işletir — bir operasyon reddederse tüm transaction reddedilir.
    prismaTransaction.mockImplementation(
      (async (operations: Array<Promise<unknown>>) => {
        const results: unknown[] = [];
        for (const operation of operations) results.push(await operation);
        return results;
      }) as never,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it('DELETE: SUPER_ADMIN rota + durakları siler; delete audit yazılır', async () => {
    const response = await deleteRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, { method: 'DELETE' }),
      ID_CTX,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { id: string; deleted: boolean };
    expect(body).toEqual({ id: ROUTE_ID, deleted: true });
    expect(stopDeleteMany).toHaveBeenCalledWith({ where: { routeId: ROUTE_ID } });
    expect(routeDelete).toHaveBeenCalledWith({ where: { id: ROUTE_ID } });
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'delete', entityType: 'route', result: 'success' }),
    );
  });

  it('DELETE: CONTENT_ADMIN de silebilir → 200', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'CONTENT_ADMIN' }) as never);
    const response = await deleteRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, { method: 'DELETE' }),
      ID_CTX,
    );
    expect(response.status).toBe(200);
    expect(routeDelete).toHaveBeenCalledWith({ where: { id: ROUTE_ID } });
  });

  it('DELETE: EDITOR silemez → 403 (§5.1)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const response = await deleteRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, { method: 'DELETE' }),
      ID_CTX,
    );
    expect(response.status).toBe(403);
    expect(stopDeleteMany).not.toHaveBeenCalled();
    expect(routeDelete).not.toHaveBeenCalled();
  });

  it('DELETE: TRANSLATOR/VIEWER/ANALYST/SPONSOR_MANAGER → 403', async () => {
    for (const role of ['TRANSLATOR', 'VIEWER', 'ANALYST', 'SPONSOR_MANAGER'] as const) {
      sessionFindUnique.mockResolvedValue(buildSessionRecord({ role }) as never);
      const response = await deleteRoute(
        makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, { method: 'DELETE' }),
        ID_CTX,
      );
      expect(response.status).toBe(403);
    }
    expect(stopDeleteMany).not.toHaveBeenCalled();
    expect(routeDelete).not.toHaveBeenCalled();
  });

  it('DELETE: oturumsuz → 401; CSRF yok/yanlış → 403', async () => {
    const unauthResponse = await deleteRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, { method: 'DELETE', session: false }),
      ID_CTX,
    );
    expect(unauthResponse.status).toBe(401);

    const missingCsrfResponse = await deleteRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, { method: 'DELETE', csrf: 'missing' }),
      ID_CTX,
    );
    expect(missingCsrfResponse.status).toBe(403);

    const wrongCsrfResponse = await deleteRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, { method: 'DELETE', csrf: 'wrong' }),
      ID_CTX,
    );
    expect(wrongCsrfResponse.status).toBe(403);
    expect(stopDeleteMany).not.toHaveBeenCalled();
    expect(routeDelete).not.toHaveBeenCalled();
  });

  it('DELETE: cityAccess dışındaki CONTENT_ADMIN → 403', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'CONTENT_ADMIN' }) as never);
    cityAccessFindUnique.mockResolvedValue(null as never);
    const response = await deleteRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, { method: 'DELETE' }),
      ID_CTX,
    );
    expect(response.status).toBe(403);
    expect(stopDeleteMany).not.toHaveBeenCalled();
    expect(routeDelete).not.toHaveBeenCalled();
  });

  it('DELETE: geçersiz id → 400', async () => {
    const response = await deleteRoute(
      makeAdminRequest('/api/admin/routes/not-an-id', { method: 'DELETE' }),
      routeCtx({ id: 'not-an-id' }),
    );
    expect(response.status).toBe(400);
    expect(routeDelete).not.toHaveBeenCalled();
  });

  it('DELETE: olmayan rota → 404', async () => {
    routeFindUnique.mockResolvedValue(null as never);
    const response = await deleteRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, { method: 'DELETE' }),
      ID_CTX,
    );
    expect(response.status).toBe(404);
    expect(stopDeleteMany).not.toHaveBeenCalled();
    expect(routeDelete).not.toHaveBeenCalled();
  });

  it('DELETE: audit yazılamazsa şablon + duraklar GERİ YÜKLENİR (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await deleteRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, { method: 'DELETE' }),
      ID_CTX,
    );
    expect(response.status).toBe(500);
    expect(stopDeleteMany).toHaveBeenCalledWith({ where: { routeId: ROUTE_ID } });
    expect(routeDelete).toHaveBeenCalledWith({ where: { id: ROUTE_ID } });
    // rollback: şablon orijinal alanları (id dahil) + durakları ile yeniden oluşur
    expect(routeCreate).toHaveBeenCalledTimes(1);
    const data = routeCreate.mock.calls[0]![0]!.data as Record<string, unknown> & {
      stops?: { create: unknown[] };
    };
    expect(data.id).toBe(ROUTE_ID);
    expect(data.slug).toBe('tarihi-merkez');
    // sadakat: orijinal createdAt/updatedAt değerleri geri yüklenir
    expect(data.createdAt).toBe(ROUTE_CREATED_AT);
    expect(data.updatedAt).toBe(ROUTE_UPDATED_AT);
    expect(data.stops?.create).toHaveLength(1);
    consoleSpy.mockRestore();
  });

  it('DELETE: şablon silme başarısız → transaction geri alınır; duraklar kaybolmaz, audit YAZILMAZ', async () => {
    routeDelete.mockRejectedValue(new Error('template delete failed'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await deleteRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, { method: 'DELETE' }),
      ID_CTX,
    );
    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('INTERNAL_ERROR');
    // durak + şablon silme TEK $transaction'da gider (array form, 2 operasyon)
    expect(prismaTransaction).toHaveBeenCalledTimes(1);
    const operations = prismaTransaction.mock.calls[0]![0] as unknown as unknown[];
    expect(operations).toHaveLength(2);
    // transaction reddedildiği için delete audit success YAZILMAZ
    expect(auditEntries()).not.toContainEqual(
      expect.objectContaining({ action: 'delete', result: 'success' }),
    );
    // restore da tetiklenmez (silme hiç tamamlanmadı)
    expect(routeCreate).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('DELETE: audit + geri yükleme başarısız → restore hatası console.error izi bırakır', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    routeCreate.mockRejectedValue(new Error('restore failed'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await deleteRoute(
      makeAdminRequest(`/api/admin/routes/${ROUTE_ID}`, { method: 'DELETE' }),
      ID_CTX,
    );
    expect(response.status).toBe(500);
    // restore başarısızlığı sessizce yutulmaz — id/slug izi düşer
    expect(consoleSpy).toHaveBeenCalledWith(
      '[route-delete] restore failed',
      expect.objectContaining({ id: ROUTE_ID, slug: 'tarihi-merkez' }),
    );
    consoleSpy.mockRestore();
  });
});
