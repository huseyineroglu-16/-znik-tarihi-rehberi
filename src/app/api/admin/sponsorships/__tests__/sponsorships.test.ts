import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    place: { findUnique: vi.fn() },
    sponsorship: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    adminSession: { findUnique: vi.fn(), update: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { POST as createSponsorship } from '@/app/api/admin/places/[id]/sponsorships/route';
import { PATCH as patchSponsorship } from '@/app/api/admin/sponsorships/[id]/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import { buildSessionRecord, makeAdminRequest, routeCtx } from '../../__tests__/helpers';

const placeFindUnique = vi.mocked(prisma.place.findUnique);
const sponsorshipFindUnique = vi.mocked(prisma.sponsorship.findUnique);
const sponsorshipFindFirst = vi.mocked(prisma.sponsorship.findFirst);
const sponsorshipCreate = vi.mocked(prisma.sponsorship.create);
const sponsorshipUpdate = vi.mocked(prisma.sponsorship.update);
const sponsorshipDelete = vi.mocked(prisma.sponsorship.delete);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);
const auditCreate = vi.mocked(prisma.auditLog.create);

const CITY_ID = '11111111-1111-4111-8111-111111111111';
const PLACE_ID = '22222222-2222-4222-8222-222222222222';
const SPONSORSHIP_ID = '33333333-3333-4333-8333-333333333333';

function validSponsorshipBody(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    label: { tr: 'Sponsorlu', en: 'Sponsored' },
    startDate: '2026-01-01T00:00:00Z',
    endDate: '2026-12-31T23:59:59Z',
    priority: 5,
    radiusMeters: 1000,
    ...overrides,
  });
}

function sponsorshipRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: SPONSORSHIP_ID,
    placeId: PLACE_ID,
    campaign: null,
    active: true,
    startDate: new Date('2026-01-01T00:00:00Z'),
    endDate: new Date('2026-12-31T23:59:59Z'),
    priority: 5,
    radiusMeters: 1000,
    label: { tr: 'Sponsorlu', en: 'Sponsored' },
    place: { cityId: CITY_ID, slug: 'ornek-mekan', deletedAt: null },
    ...overrides,
  };
}

const auditEntries = () =>
  auditCreate.mock.calls.map((c) => c[0].data as { action: string; result: string; entityType: string });

const PLACE_CTX = routeCtx({ id: PLACE_ID });
const SPONSOR_CTX = routeCtx({ id: SPONSORSHIP_ID });

describe('POST /api/admin/places/{id}/sponsorships (spec §8.4, §5.4, §7.9)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SPONSOR_MANAGER' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    placeFindUnique.mockResolvedValue({
      id: PLACE_ID,
      cityId: CITY_ID,
      slug: 'ornek-mekan',
      deletedAt: null,
    } as never);
    sponsorshipFindFirst.mockResolvedValue(null as never);
    sponsorshipCreate.mockResolvedValue({ id: SPONSORSHIP_ID } as never);
    sponsorshipDelete.mockResolvedValue({} as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('SPONSOR_MANAGER geçerli sponsorluk → 201 + sponsorship_change audit', async () => {
    const response = await createSponsorship(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}/sponsorships`, {
        body: validSponsorshipBody(),
        headers: { 'content-type': 'application/json' },
      }),
      PLACE_CTX,
    );
    expect(response.status).toBe(201);
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({
        action: 'sponsorship_change',
        entityType: 'sponsorship',
        result: 'success',
      }),
    );
  });

  it('endDate <= startDate → 400', async () => {
    const response = await createSponsorship(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}/sponsorships`, {
        body: validSponsorshipBody({
          startDate: '2026-12-31T23:59:59Z',
          endDate: '2026-01-01T00:00:00Z',
        }),
        headers: { 'content-type': 'application/json' },
      }),
      PLACE_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('priority > 10 → 400 (bounded int)', async () => {
    const response = await createSponsorship(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}/sponsorships`, {
        body: validSponsorshipBody({ priority: 11 }),
        headers: { 'content-type': 'application/json' },
      }),
      PLACE_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('priority negatif → 400; radiusMeters 0 → 400; radiusMeters 5001 → 400', async () => {
    for (const override of [{ priority: -1 }, { radiusMeters: 0 }, { radiusMeters: 5001 }]) {
      const response = await createSponsorship(
        makeAdminRequest(`/api/admin/places/${PLACE_ID}/sponsorships`, {
          body: validSponsorshipBody(override),
          headers: { 'content-type': 'application/json' },
        }),
        PLACE_CTX,
      );
      expect(response.status).toBe(400);
    }
    expect(sponsorshipCreate).not.toHaveBeenCalled();
  });

  it('label boş/eksik → 400 (§5.4 "sponsor label boş olamaz")', async () => {
    const response = await createSponsorship(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}/sponsorships`, {
        body: validSponsorshipBody({ label: undefined }),
        headers: { 'content-type': 'application/json' },
      }),
      PLACE_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('aktif sponsorluk tarih ÇAKIŞMASI → 409 (§5.4)', async () => {
    sponsorshipFindFirst.mockResolvedValue({ id: 'other' } as never);
    const response = await createSponsorship(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}/sponsorships`, {
        body: validSponsorshipBody(),
        headers: { 'content-type': 'application/json' },
      }),
      PLACE_CTX,
    );
    expect(response.status).toBe(409);
    expect(sponsorshipCreate).not.toHaveBeenCalled();
  });

  it('EDITOR → 403 (PLACE_WRITE_ROLES dışı); oturumsuz → 401; CSRF yok → 403', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const editorResponse = await createSponsorship(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}/sponsorships`, {
        body: validSponsorshipBody(),
        headers: { 'content-type': 'application/json' },
      }),
      PLACE_CTX,
    );
    expect(editorResponse.status).toBe(403);

    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SPONSOR_MANAGER' }) as never);
    const unauthResponse = await createSponsorship(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}/sponsorships`, {
        body: validSponsorshipBody(),
        session: false,
        headers: { 'content-type': 'application/json' },
      }),
      PLACE_CTX,
    );
    expect(unauthResponse.status).toBe(401);

    const csrfResponse = await createSponsorship(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}/sponsorships`, {
        body: validSponsorshipBody(),
        csrf: 'missing',
        headers: { 'content-type': 'application/json' },
      }),
      PLACE_CTX,
    );
    expect(csrfResponse.status).toBe(403);
    expect(sponsorshipCreate).not.toHaveBeenCalled();
  });

  it('cityAccess dışı → 403; bilinmeyen alan → 400', async () => {
    cityAccessFindUnique.mockResolvedValue(null as never);
    const forbiddenResponse = await createSponsorship(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}/sponsorships`, {
        body: validSponsorshipBody(),
        headers: { 'content-type': 'application/json' },
      }),
      PLACE_CTX,
    );
    expect(forbiddenResponse.status).toBe(403);

    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    const unknownResponse = await createSponsorship(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}/sponsorships`, {
        body: validSponsorshipBody({ boost: 100 }),
        headers: { 'content-type': 'application/json' },
      }),
      PLACE_CTX,
    );
    expect(unknownResponse.status).toBe(400);
  });

  it('soft-delete edilmiş mekana sponsorluk → 404 (F-1; §7.8)', async () => {
    placeFindUnique.mockResolvedValue({
      id: PLACE_ID,
      cityId: CITY_ID,
      slug: 'ornek-mekan',
      deletedAt: new Date('2026-01-01T00:00:00Z'),
    } as never);
    const response = await createSponsorship(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}/sponsorships`, {
        body: validSponsorshipBody(),
        headers: { 'content-type': 'application/json' },
      }),
      PLACE_CTX,
    );
    expect(response.status).toBe(404);
    expect(sponsorshipCreate).not.toHaveBeenCalled();
    // Başarısız deneme audit'i YOK — mutasyon gerçekleşmedi (varlık sızdırmaz 404).
    expect(auditEntries()).not.toContainEqual(
      expect.objectContaining({ action: 'sponsorship_change', result: 'success' }),
    );
  });

  it('audit yazılamazsa kayıt SİLİNİR (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await createSponsorship(
      makeAdminRequest(`/api/admin/places/${PLACE_ID}/sponsorships`, {
        body: validSponsorshipBody(),
        headers: { 'content-type': 'application/json' },
      }),
      PLACE_CTX,
    );
    expect(response.status).toBe(500);
    expect(sponsorshipDelete).toHaveBeenCalledWith({ where: { id: SPONSORSHIP_ID } });
    consoleSpy.mockRestore();
  });
});

describe('PATCH /api/admin/sponsorships/{id} (spec §8.4, §5.4, §7.9)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SPONSOR_MANAGER' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    sponsorshipFindUnique.mockResolvedValue(sponsorshipRecord() as never);
    sponsorshipFindFirst.mockResolvedValue(null as never);
    sponsorshipUpdate.mockResolvedValue({} as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('priority güncelleme → 200 + sponsorship_change audit (before/after)', async () => {
    const response = await patchSponsorship(
      makeAdminRequest(`/api/admin/sponsorships/${SPONSORSHIP_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ priority: 8 }),
        headers: { 'content-type': 'application/json' },
      }),
      SPONSOR_CTX,
    );
    expect(response.status).toBe(200);
    const entries = auditEntries();
    expect(entries).toContainEqual(
      expect.objectContaining({
        action: 'sponsorship_change',
        entityType: 'sponsorship',
        result: 'success',
      }),
    );
    const data = sponsorshipUpdate.mock.calls[0]![0]!.data as Record<string, unknown>;
    expect(data.priority).toBe(8);
  });

  it('birleşik tarih kontrolü: startDate ileri alınca endDate′i geçerse → 400', async () => {
    const response = await patchSponsorship(
      makeAdminRequest(`/api/admin/sponsorships/${SPONSORSHIP_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ startDate: '2027-06-01T00:00:00Z' }),
        headers: { 'content-type': 'application/json' },
      }),
      SPONSOR_CTX,
    );
    expect(response.status).toBe(400);
    expect(sponsorshipUpdate).not.toHaveBeenCalled();
  });

  it('radiusMeters bound aşımı → 400', async () => {
    const response = await patchSponsorship(
      makeAdminRequest(`/api/admin/sponsorships/${SPONSORSHIP_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ radiusMeters: 9999 }),
        headers: { 'content-type': 'application/json' },
      }),
      SPONSOR_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('çakışan aktif sponsorluk (kendi hariç) → 409', async () => {
    sponsorshipFindFirst.mockResolvedValue({ id: 'other' } as never);
    const response = await patchSponsorship(
      makeAdminRequest(`/api/admin/sponsorships/${SPONSORSHIP_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ endDate: '2027-01-01T00:00:00Z' }),
        headers: { 'content-type': 'application/json' },
      }),
      SPONSOR_CTX,
    );
    expect(response.status).toBe(409);
    expect(sponsorshipUpdate).not.toHaveBeenCalled();
  });

  it('VIEWER → 403; oturumsuz → 401; CSRF yok → 403', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'VIEWER' }) as never);
    const viewerResponse = await patchSponsorship(
      makeAdminRequest(`/api/admin/sponsorships/${SPONSORSHIP_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ priority: 1 }),
        headers: { 'content-type': 'application/json' },
      }),
      SPONSOR_CTX,
    );
    expect(viewerResponse.status).toBe(403);

    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SPONSOR_MANAGER' }) as never);
    const unauthResponse = await patchSponsorship(
      makeAdminRequest(`/api/admin/sponsorships/${SPONSORSHIP_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ priority: 1 }),
        session: false,
        headers: { 'content-type': 'application/json' },
      }),
      SPONSOR_CTX,
    );
    expect(unauthResponse.status).toBe(401);

    const csrfResponse = await patchSponsorship(
      makeAdminRequest(`/api/admin/sponsorships/${SPONSORSHIP_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ priority: 1 }),
        csrf: 'missing',
        headers: { 'content-type': 'application/json' },
      }),
      SPONSOR_CTX,
    );
    expect(csrfResponse.status).toBe(403);
    expect(sponsorshipUpdate).not.toHaveBeenCalled();
  });

  it('cityAccess dışı → 403 FORBIDDEN_CITY', async () => {
    cityAccessFindUnique.mockResolvedValue(null as never);
    const response = await patchSponsorship(
      makeAdminRequest(`/api/admin/sponsorships/${SPONSORSHIP_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ priority: 1 }),
        headers: { 'content-type': 'application/json' },
      }),
      SPONSOR_CTX,
    );
    expect(response.status).toBe(403);
  });

  it('soft-delete edilmiş mekana ait sponsorluk PATCH → 404 (F-1; §7.8)', async () => {
    sponsorshipFindUnique.mockResolvedValue(
      sponsorshipRecord({
        place: { cityId: CITY_ID, slug: 'ornek-mekan', deletedAt: new Date('2026-01-01T00:00:00Z') },
      }) as never,
    );
    const response = await patchSponsorship(
      makeAdminRequest(`/api/admin/sponsorships/${SPONSORSHIP_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ priority: 1 }),
        headers: { 'content-type': 'application/json' },
      }),
      SPONSOR_CTX,
    );
    expect(response.status).toBe(404);
    expect(sponsorshipUpdate).not.toHaveBeenCalled();
  });

  it('audit başarısız → önceki değerlere ROLLBACK (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await patchSponsorship(
      makeAdminRequest(`/api/admin/sponsorships/${SPONSORSHIP_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ priority: 9 }),
        headers: { 'content-type': 'application/json' },
      }),
      SPONSOR_CTX,
    );
    expect(response.status).toBe(500);
    expect(sponsorshipUpdate).toHaveBeenCalledTimes(2);
    const rollback = sponsorshipUpdate.mock.calls[1]![0]!.data as Record<string, unknown>;
    expect(rollback.priority).toBe(5); // önceki değer
    consoleSpy.mockRestore();
  });
});
