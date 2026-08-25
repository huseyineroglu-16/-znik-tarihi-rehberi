import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findUnique: vi.fn() },
    site: { findUnique: vi.fn(), findFirst: vi.fn() },
    adminSession: { findUnique: vi.fn(), update: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { POST as generateQr } from '@/app/api/admin/qr/generate/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import { buildSessionRecord, makeAdminRequest, routeCtx } from '../../__tests__/helpers';

const cityFindUnique = vi.mocked(prisma.city.findUnique);
const siteFindFirst = vi.mocked(prisma.site.findFirst);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);

const CITY_ID = '11111111-1111-4111-8111-111111111111';
const SITE_ID = '22222222-2222-4222-8222-222222222222';

function validBody(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({ citySlug: 'iznik', siteSlug: 'ayasofya', ...overrides });
}

describe('POST /api/admin/qr/generate (spec §8.4, §5.4, §13.8)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    cityFindUnique.mockResolvedValue({ id: CITY_ID } as never);
    siteFindFirst.mockResolvedValue({ id: SITE_ID } as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('çıktı YALNIZ internal canonical path: /{citySlug}/e/{siteSlug}?src=qr&lang=auto', async () => {
    const response = await generateQr(
      makeAdminRequest('/api/admin/qr/generate', {
        body: validBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { url: string };
    expect(body.url).toBe('/iznik/e/ayasofya?src=qr&lang=auto');
    // Mutlak URL / dış origin YOK (open redirect yüzeyi yok)
    expect(body.url.startsWith('/')).toBe(true);
    expect(body.url).not.toMatch(/^https?:/);
  });

  it('girdi query/body hedef path′i DEĞİŞTIREMEZ — bilinmeyen alan → 400', async () => {
    const response = await generateQr(
      makeAdminRequest('/api/admin/qr/generate', {
        body: validBody({ target: 'https://evil.example', url: 'https://evil.example' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('path traversal slug → 400', async () => {
    const response = await generateQr(
      makeAdminRequest('/api/admin/qr/generate', {
        body: validBody({ siteSlug: '../admin' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('bilinmeyen şehir → 404; bilinmeyen eser → 404', async () => {
    cityFindUnique.mockResolvedValue(null as never);
    const cityResponse = await generateQr(
      makeAdminRequest('/api/admin/qr/generate', {
        body: validBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(cityResponse.status).toBe(404);

    cityFindUnique.mockResolvedValue({ id: CITY_ID } as never);
    siteFindFirst.mockResolvedValue(null as never);
    const siteResponse = await generateQr(
      makeAdminRequest('/api/admin/qr/generate', {
        body: validBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(siteResponse.status).toBe(404);
  });

  it('VIEWER → 403 (QR_GENERATE_ROLES dışı)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'VIEWER' }) as never);
    const response = await generateQr(
      makeAdminRequest('/api/admin/qr/generate', {
        body: validBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(403);
  });

  it('oturumsuz → 401; CSRF yok → 403; cityAccess dışı → 403', async () => {
    const unauthResponse = await generateQr(
      makeAdminRequest('/api/admin/qr/generate', {
        body: validBody(),
        session: false,
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(unauthResponse.status).toBe(401);

    const csrfResponse = await generateQr(
      makeAdminRequest('/api/admin/qr/generate', {
        body: validBody(),
        csrf: 'missing',
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(csrfResponse.status).toBe(403);

    cityAccessFindUnique.mockResolvedValue(null as never);
    const forbiddenResponse = await generateQr(
      makeAdminRequest('/api/admin/qr/generate', {
        body: validBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(forbiddenResponse.status).toBe(403);
  });
});
