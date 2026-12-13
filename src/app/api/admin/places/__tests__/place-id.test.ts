import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';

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
import { PATCH as patchPlace, DELETE as deletePlace } from '@/app/api/admin/places/[id]/route';
import { publishedPlacesWhere } from '@/lib/db/published';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import {
  buildSessionRecord,
  makeAdminRequest,
  routeCtx,
} from '../../__tests__/helpers';

const placeFindUnique = vi.mocked(prisma.place.findUnique);
const placeUpdate = vi.mocked(prisma.place.update);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);
const auditCreate = vi.mocked(prisma.auditLog.create);

const CITY_ID = '11111111-1111-4111-8111-111111111111';
const PLACE_ID = '55555555-5555-4555-8555-555555555555';

function placeRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: PLACE_ID,
    cityId: CITY_ID,
    slug: 'ayasofya-lokantasi',
    name: { tr: 'Ayasofya Lokantası', en: 'Hagia Sophia Restaurant' },
    category: 'restaurant',
    tags: ['lokanta'],
    description: { tr: 'Açıklama' },
    lat: 40.44,
    lng: 29.72,
    address: 'Ayasofya Sk. No:1',
    phone: '+902247571234',
    website: 'https://ornek.test',
    menuUrl: null,
    instagram: null,
    priceLevel: '₺₺',
    openingHours: { mon: '09:00-23:00' },
    images: [],
    accessibility: null,
    familyFriendly: false,
    outdoor: false,
    indoor: true,
    toilet: true,
    parking: false,
    published: true,
    publishedAt: new Date('2026-01-01T00:00:00Z'),
    deletedAt: null,
    updatedBy: 'admin-1',
    ...overrides,
  };
}

const auditEntries = () =>
  auditCreate.mock.calls.map((c) => c[0].data as { action: string; result: string; entityType: string });

function patchRequest(body: Record<string, unknown>, options: { csrf?: 'valid' | 'missing' | 'wrong'; session?: boolean } = {}) {
  return makeAdminRequest(`/api/admin/places/${PLACE_ID}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
    ...options,
  });
}

describe('PATCH /api/admin/places/[id] (spec §8.4, §5.4, §7.8)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'CONTENT_ADMIN' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    placeFindUnique.mockResolvedValue(placeRecord() as never);
    placeUpdate.mockResolvedValue({} as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('sahip olunan alanlar güncellenir: phone normalize + translation sanitize + audit', async () => {
    const response = await patchPlace(
      patchRequest({
        phone: '0090 224 757 12 34',
        name: { tr: 'Yeni Ad', en: 'New Name' },
        toilet: false,
      }),
      routeCtx({ id: PLACE_ID }),
    );

    expect(response.status).toBe(200);
    const data = placeUpdate.mock.calls[0]![0]!.data as Record<string, unknown>;
    expect(data.phone).toBe('+902247571234');
    expect(data.name).toEqual({ tr: 'Yeni Ad', en: 'New Name' });
    expect(data.toilet).toBe(false);
    // Dokunulmayan alanlar yazılmaz (kısmi güncelleme)
    expect(data.website).toBeUndefined();
    expect(data.slug).toBeUndefined();
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'update', entityType: 'place', result: 'success' }),
    );
  });

  it('null nullable alanı TEMİZLER (PATCH semantiği)', async () => {
    const response = await patchPlace(
      patchRequest({ website: null, description: null }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(response.status).toBe(200);
    const data = placeUpdate.mock.calls[0]![0]!.data as Record<string, unknown>;
    expect(data.website).toBeNull();
    expect(data.description).toBe(Prisma.DbNull);
  });

  it('URL şema whitelist: javascript:/data:/file: → 400 (§9.5)', async () => {
    for (const [field, url] of [
      ['website', 'javascript:alert(1)'],
      ['menuUrl', 'data:text/html;base64,PHNjcmlwdD4='],
      ['instagram', 'file:///etc/passwd'],
    ] as const) {
      const response = await patchPlace(
        patchRequest({ [field]: url }),
        routeCtx({ id: PLACE_ID }),
      );
      expect(response.status).toBe(400);
    }
    expect(placeUpdate).not.toHaveBeenCalled();
  });

  it('bilinmeyen alan → 400 (mass-assignment reddi)', async () => {
    const response = await patchPlace(
      patchRequest({ boost: 999, slug: 'yeni-slug' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(response.status).toBe(400);
    expect(placeUpdate).not.toHaveBeenCalled();
  });

  it('kategori §12.2 whitelist dışı → 400; slug çakışması → 409', async () => {
    const categoryResponse = await patchPlace(
      patchRequest({ category: 'museum' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(categoryResponse.status).toBe(400);

    placeFindUnique.mockResolvedValueOnce(placeRecord() as never) // loadPlace
      .mockResolvedValueOnce({ id: 'other-place' } as never); // slug clash
    const clashResponse = await patchPlace(
      patchRequest({ slug: 'baska-slug' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(clashResponse.status).toBe(409);
    expect(placeUpdate).not.toHaveBeenCalled();
  });

  it('SPONSOR_MANAGER güncelleyebilir (§5.1 mekan yönetimi)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SPONSOR_MANAGER' }) as never);
    const response = await patchPlace(
      patchRequest({ priceLevel: '₺₺₺' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(response.status).toBe(200);
  });

  it('SPONSOR_MANAGER published=true → 403 (publish ayrı yetki, §5.2)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SPONSOR_MANAGER' }) as never);
    // Yayın dışı mekanı yayına alma denemesi = publish geçişi
    placeFindUnique.mockResolvedValue(placeRecord({ published: false, publishedAt: null }) as never);
    const response = await patchPlace(
      patchRequest({ published: true }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(response.status).toBe(403);
    expect(placeUpdate).not.toHaveBeenCalled();
  });

  it('CONTENT_ADMIN unpublish → 200 + unpublish audit (publish geçişi ayrı action)', async () => {
    const response = await patchPlace(
      patchRequest({ published: false }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(response.status).toBe(200);
    const data = placeUpdate.mock.calls[0]![0]!.data as Record<string, unknown>;
    expect(data.published).toBe(false);
    expect(data.publishedAt).toBeNull();
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'unpublish', entityType: 'place', result: 'success' }),
    );
  });

  it('VIEWER → 403; oturumsuz → 401; CSRF yok → 403; cityAccess dışı → 403', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'VIEWER' }) as never);
    const viewerResponse = await patchPlace(
      patchRequest({ priceLevel: '₺' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(viewerResponse.status).toBe(403);

    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'CONTENT_ADMIN' }) as never);
    const unauthResponse = await patchPlace(
      patchRequest({ priceLevel: '₺' }, { session: false }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(unauthResponse.status).toBe(401);

    const csrfResponse = await patchPlace(
      patchRequest({ priceLevel: '₺' }, { csrf: 'missing' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(csrfResponse.status).toBe(403);

    cityAccessFindUnique.mockResolvedValue(null as never);
    const cityResponse = await patchPlace(
      patchRequest({ priceLevel: '₺' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(cityResponse.status).toBe(403);
    expect(placeUpdate).not.toHaveBeenCalled();
  });

  it('soft-delete edilmiş mekan → 404 (diriltme kapalı)', async () => {
    placeFindUnique.mockResolvedValue(placeRecord({ deletedAt: new Date() }) as never);
    const response = await patchPlace(
      patchRequest({ priceLevel: '₺' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(response.status).toBe(404);
    expect(placeUpdate).not.toHaveBeenCalled();
  });

  it('boş gövde → unchanged (mutasyon/audit YOK)', async () => {
    const response = await patchPlace(patchRequest({}), routeCtx({ id: PLACE_ID }));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { unchanged: boolean };
    expect(body.unchanged).toBe(true);
    expect(placeUpdate).not.toHaveBeenCalled();
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('audit yazılamazsa güncelleme GERİ ALINIR (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await patchPlace(
      patchRequest({ priceLevel: '₺₺₺' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(response.status).toBe(500);
    expect(placeUpdate).toHaveBeenCalledTimes(2);
    // İkinci çağrı: önceki değerlere dönüş
    const rollback = placeUpdate.mock.calls[1]![0]!.data as Record<string, unknown>;
    expect(rollback.priceLevel).toBe('₺₺');
    expect(rollback.slug).toBe('ayasofya-lokantasi');
    consoleSpy.mockRestore();
  });
});

describe('DELETE /api/admin/places/[id] (spec §5.4, ADR-0009 soft delete)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'CONTENT_ADMIN' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    placeFindUnique.mockResolvedValue(placeRecord() as never);
    placeUpdate.mockResolvedValue({} as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('soft delete: deletedAt + published=false + publishedAt=null + delete audit', async () => {
    const response = await deletePlace(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}`, { method: 'DELETE' }),
      routeCtx({ id: PLACE_ID }),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { deleted: boolean; mode: string };
    expect(body.deleted).toBe(true);
    expect(body.mode).toBe('soft-delete');

    const data = placeUpdate.mock.calls[0]![0]!.data as Record<string, unknown>;
    expect(data.deletedAt).toBeInstanceOf(Date);
    expect(data.published).toBe(false);
    expect(data.publishedAt).toBeNull();
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'delete', entityType: 'place', result: 'success' }),
    );
  });

  it('publishedScope: soft-delete edilmiş mekan public where’den DÜŞER (§8.1)', () => {
    // Kanonik public Place where: published + deletedAt yok + üst şehir published
    const where = publishedPlacesWhere(CITY_ID);
    expect(where.published).toBe(true);
    expect(where.deletedAt).toBeNull();
    // DELETE'in yazdığı durum (deletedAt set + published=false) her iki
    // koşulla da elenir — çifte savunma.
  });

  it('audit yazılamazsa silme GERİ ALINIR (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await deletePlace(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}`, { method: 'DELETE' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(response.status).toBe(500);
    expect(placeUpdate).toHaveBeenCalledTimes(2);
    const rollback = placeUpdate.mock.calls[1]![0]!.data as Record<string, unknown>;
    expect(rollback.deletedAt).toBeNull();
    expect(rollback.published).toBe(true); // önceki durum geri yüklenir
    consoleSpy.mockRestore();
  });

  it('SPONSOR_MANAGER silebilir (§5.1); VIEWER → 403', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SPONSOR_MANAGER' }) as never);
    const sponsorResponse = await deletePlace(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}`, { method: 'DELETE' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(sponsorResponse.status).toBe(200);

    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'VIEWER' }) as never);
    const viewerResponse = await deletePlace(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}`, { method: 'DELETE' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(viewerResponse.status).toBe(403);
    expect(placeUpdate).toHaveBeenCalledTimes(1); // yalnız sponsor çağrısınınki
  });

  it('zaten silinmiş mekan → 404; cityAccess dışı → 403; CSRF yok → 403', async () => {
    placeFindUnique.mockResolvedValue(placeRecord({ deletedAt: new Date() }) as never);
    const deletedResponse = await deletePlace(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}`, { method: 'DELETE' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(deletedResponse.status).toBe(404);

    placeFindUnique.mockResolvedValue(placeRecord() as never);
    cityAccessFindUnique.mockResolvedValue(null as never);
    const cityResponse = await deletePlace(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}`, { method: 'DELETE' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(cityResponse.status).toBe(403);

    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    const csrfResponse = await deletePlace(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}`, { method: 'DELETE', csrf: 'missing' }),
      routeCtx({ id: PLACE_ID }),
    );
    expect(csrfResponse.status).toBe(403);
    expect(placeUpdate).not.toHaveBeenCalled();
  });

  it('geçersiz id → 400', async () => {
    const response = await deletePlace(
      makeAdminRequest('/api/admin/places/not-a-uuid', { method: 'DELETE' }),
      routeCtx({ id: 'not-a-uuid' }),
    );
    expect(response.status).toBe(400);
  });
});
