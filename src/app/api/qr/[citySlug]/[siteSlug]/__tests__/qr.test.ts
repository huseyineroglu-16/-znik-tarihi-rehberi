import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findMany: vi.fn(), findFirst: vi.fn() },
    site: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    place: { findFirst: vi.fn(), findMany: vi.fn() },
    userProgress: { create: vi.fn() },
    analyticsEvent: { create: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { GET as qrRedirect } from '@/app/api/qr/[citySlug]/[siteSlug]/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const cityFindFirst = vi.mocked(prisma.city.findFirst);
const siteFindFirst = vi.mocked(prisma.site.findFirst);

const CITY = {
  id: 'city-1',
  slug: 'iznik',
  name: { tr: 'İznik' },
  country: 'Türkiye',
  centerLat: 40.44,
  centerLng: 29.72,
  defaultZoom: 15,
  boundingBox: {},
  supportedLangs: ['tr'],
  defaultLang: 'tr',
  coverImage: null,
  themeColor: null,
  publishedAt: new Date(),
};

function get(path: string, citySlug: string, siteSlug: string): Promise<Response> {
  return qrRedirect(
    new NextRequest(`http://localhost${path}`, { method: 'GET' }),
    { params: Promise.resolve({ citySlug, siteSlug }) },
  ) as Promise<Response>;
}

describe('GET /api/qr/{citySlug}/{siteSlug} (spec §8.3, §13.8)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    vi.unstubAllEnvs();
    cityFindFirst.mockResolvedValue(CITY as never);
    siteFindFirst.mockResolvedValue({ slug: 'yesil-cami' } as never);
  });

  it("happy path: internal canonical eser URL'ine redirect", async () => {
    const response = await get('/api/qr/iznik/yesil-cami', 'iznik', 'yesil-cami');
    expect(response.status).toBe(302);
    const location = response.headers.get('location')!;
    expect(location).toBe('http://localhost/iznik/eser/yesil-cami?src=qr');
    // Internal hedef: aynı origin, canonical path.
    const url = new URL(location);
    expect(url.origin).toBe('http://localhost');
    expect(url.pathname).toBe('/iznik/eser/yesil-cami');
    expect(url.searchParams.get('src')).toBe('qr');
  });

  it('dış URL parametreleri hedefi etkileyemez — open redirect YOK (§13.8)', async () => {
    const response = await get(
      '/api/qr/iznik/yesil-cami?url=https%3A%2F%2Fevil.example%2Fphish&next=//evil.example',
      'iznik',
      'yesil-cami',
    );
    expect(response.status).toBe(302);
    const location = response.headers.get('location')!;
    expect(location).toBe('http://localhost/iznik/eser/yesil-cami?src=qr');
    expect(location).not.toContain('evil');
  });

  it('draft/unpublished site → 404 (URL tahminiyle draft erişilemez)', async () => {
    siteFindFirst.mockResolvedValue(null as never);
    const response = await get('/api/qr/iznik/gizli-eser', 'iznik', 'gizli-eser');
    expect(response.status).toBe(404);
    expect((siteFindFirst.mock.calls[0]![0] as { where: unknown }).where).toMatchObject({
      published: true,
      deletedAt: null,
      slug: 'gizli-eser',
    });
  });

  it('unpublished şehir → 404', async () => {
    cityFindFirst.mockResolvedValue(null as never);
    const response = await get('/api/qr/bursa/yesil-cami', 'bursa', 'yesil-cami');
    expect(response.status).toBe(404);
  });

  it('geçersiz slug formatı → 400 (path traversal/encoded bypass reddi)', async () => {
    expect((await get('/api/qr/../admin', '..', 'admin')).status).toBe(400);
    expect((await get('/api/qr/iznik/a%2Fb', 'iznik', 'a/b')).status).toBe(400);
    expect((await get('/api/qr/iznik/UPPER', 'iznik', 'UPPER')).status).toBe(400);
  });

  it('L-2: redirect origin NEXT_PUBLIC_SITE_URL’den türetilir — Host/istek origin spoof’u etkisiz', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    // İstek "evil.example" origin'inden gelse bile hedef trusted origin'de.
    const response = await qrRedirect(
      new NextRequest('https://evil.example/api/qr/iznik/yesil-cami', {
        method: 'GET',
        headers: { host: 'evil.example' },
      }),
      { params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'yesil-cami' }) },
    );

    expect(response.status).toBe(302);
    const location = response.headers.get('location')!;
    expect(location).toBe('https://iznik.example/iznik/eser/yesil-cami?src=qr');
    expect(location).not.toContain('evil.example');
  });

  it('abuse rate limit → 429 + Retry-After (§8.5)', async () => {
    vi.stubEnv('RATE_LIMIT_QR_PER_MIN', '2');
    expect((await get('/api/qr/iznik/yesil-cami', 'iznik', 'yesil-cami')).status).toBe(302);
    expect((await get('/api/qr/iznik/yesil-cami', 'iznik', 'yesil-cami')).status).toBe(302);
    const blocked = await get('/api/qr/iznik/yesil-cami', 'iznik', 'yesil-cami');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).not.toBeNull();
  });
});
