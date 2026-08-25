import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    place: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    city: { findUnique: vi.fn() },
    adminSession: { findUnique: vi.fn(), update: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn(), findMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { GET as listPlaces, POST as createPlace } from '@/app/api/admin/places/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import {
  buildSessionRecord,
  makeAdminGetRequest,
  makeAdminRequest,
  routeCtx,
} from '../../__tests__/helpers';

const placeFindUnique = vi.mocked(prisma.place.findUnique);
const placeFindMany = vi.mocked(prisma.place.findMany);
const placeCount = vi.mocked(prisma.place.count);
const placeCreate = vi.mocked(prisma.place.create);
const placeDelete = vi.mocked(prisma.place.delete);
const cityFindUnique = vi.mocked(prisma.city.findUnique);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);
const accessFindMany = vi.mocked(prisma.adminUserCityAccess.findMany);
const auditCreate = vi.mocked(prisma.auditLog.create);

const CITY_ID = '11111111-1111-4111-8111-111111111111';

function validCreateBody(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    cityId: CITY_ID,
    slug: 'yeni-mekan',
    name: { tr: 'Yeni Mekan', en: 'New Place' },
    category: 'restaurant',
    lat: 40.44,
    lng: 29.72,
    ...overrides,
  });
}

const auditEntries = () =>
  auditCreate.mock.calls.map((c) => c[0].data as { action: string; result: string; entityType: string });

describe('GET/POST /api/admin/places (spec §8.4, §5.4, §7.8)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'CONTENT_ADMIN' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    accessFindMany.mockResolvedValue([{ cityId: CITY_ID }] as never);
    cityFindUnique.mockResolvedValue({ id: CITY_ID } as never);
    placeFindUnique.mockResolvedValue(null as never);
    placeFindMany.mockResolvedValue([] as never);
    placeCount.mockResolvedValue(0 as never);
    placeCreate.mockResolvedValue({ id: 'place-new', slug: 'yeni-mekan' } as never);
    placeDelete.mockResolvedValue({} as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('GET: SPONSOR_MANAGER mekan listesini GÖREBİLİR (mekan yüzeyi onun)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SPONSOR_MANAGER' }) as never);
    const response = await listPlaces(makeAdminGetRequest('/api/admin/places'), routeCtx({}));
    expect(response.status).toBe(200);
  });

  it('GET: VIEWER okuyabilir (PLACE_READ_ROLES) — mutasyonları ayrı testte 403', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'VIEWER' }) as never);
    const response = await listPlaces(makeAdminGetRequest('/api/admin/places'), routeCtx({}));
    expect(response.status).toBe(200);
  });

  it('GET: whitelist dışı kategori filtresi → 400', async () => {
    const response = await listPlaces(
      makeAdminGetRequest('/api/admin/places?category=nightclub'),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: geçerli gövde → 201 + create audit', async () => {
    const response = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(201);
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'create', entityType: 'place', result: 'success' }),
    );
  });

  it('POST: §12.2 kategori whitelist dışı → 400', async () => {
    const response = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody({ category: 'museum' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: phone normalize — "0090 224 757 12 34" → "+902247571234" (§7.8)', async () => {
    const response = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody({ phone: '0090 224 757 12 34' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(201);
    const data = placeCreate.mock.calls[0]![0]!.data as Record<string, unknown>;
    expect(data.phone).toBe('+902247571234');
  });

  it('POST: geçersiz phone → 400', async () => {
    const response = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody({ phone: 'not-a-phone!!!' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it.each([
    ['website', 'javascript:alert(1)'],
    ['menuUrl', 'data:text/html;base64,PHNjcmlwdD4='],
    ['instagram', 'file:///etc/passwd'],
  ])('POST: %s=%s → 400 (§9.5 şema reddi)', async (field, url) => {
    const response = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody({ [field]: url }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
    expect(placeCreate).not.toHaveBeenCalled();
  });

  it('POST: https URL alanları kabul edilir', async () => {
    const response = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody({
          website: 'https://ornek.test',
          menuUrl: 'https://ornek.test/menu',
          instagram: 'https://instagram.com/ornek',
        }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(201);
  });

  it('POST: SPONSOR_MANAGER mekan OLUŞTURABİLİR (§5.1 mekan yönetimi)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SPONSOR_MANAGER' }) as never);
    const response = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(201);
  });

  it('POST: SPONSOR_MANAGER published=true → 403 (publish ayrı yetki)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SPONSOR_MANAGER' }) as never);
    const response = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody({ published: true }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(403);
    expect(placeCreate).not.toHaveBeenCalled();
  });

  it('POST: VIEWER → 403; oturumsuz → 401; CSRF yok → 403', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'VIEWER' }) as never);
    const viewerResponse = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(viewerResponse.status).toBe(403);

    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'CONTENT_ADMIN' }) as never);
    const unauthResponse = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody(),
        session: false,
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(unauthResponse.status).toBe(401);

    const csrfResponse = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody(),
        csrf: 'missing',
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(csrfResponse.status).toBe(403);
    expect(placeCreate).not.toHaveBeenCalled();
  });

  it('POST: cityAccess dışı → 403 FORBIDDEN_CITY', async () => {
    cityAccessFindUnique.mockResolvedValue(null as never);
    const response = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(403);
  });

  it('POST: bilinmeyen alan → 400; slug çakışması → 409', async () => {
    const unknownResponse = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody({ boost: 999 }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(unknownResponse.status).toBe(400);

    placeFindUnique.mockResolvedValue({ id: 'existing' } as never);
    const clashResponse = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(clashResponse.status).toBe(409);
  });

  it('POST: openingHours bilinmeyen gün anahtarı → 400', async () => {
    const response = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody({ openingHours: { fry: '09:00-23:00' } }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: audit yazılamazsa kayıt SİLİNİR (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await createPlace(
      makeAdminRequest('/api/admin/places', {
        body: validCreateBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(500);
    expect(placeDelete).toHaveBeenCalledWith({ where: { id: 'place-new' } });
    consoleSpy.mockRestore();
  });
});
