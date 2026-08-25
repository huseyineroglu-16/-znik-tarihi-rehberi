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
import { GET as search } from '@/app/api/search/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const siteFindMany = vi.mocked(prisma.site.findMany);
const placeFindMany = vi.mocked(prisma.place.findMany);

const ROUTE_CTX = { params: Promise.resolve({} as Record<string, string>) };

function get(path: string): Promise<Response> {
  const request = new NextRequest(`http://localhost${path}`, { method: 'GET' });
  return search(request, ROUTE_CTX) as Promise<Response>;
}

describe('GET /api/search (spec §8.3, §8.5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    vi.unstubAllEnvs();
    siteFindMany.mockResolvedValue([] as never);
    placeFindMany.mockResolvedValue([] as never);
  });

  it('happy path: published içerikte arama, sonuç eşleşmesi', async () => {
    siteFindMany.mockResolvedValue([
      {
        slug: 'yesil-cami',
        name: { tr: 'Yeşil Cami' },
        category: 'mosque',
        shortDescription: { tr: 'Osmanlı eseri' },
        lat: 40.43,
        lng: 29.72,
      },
      {
        slug: 'ayasofya',
        name: { tr: 'İznik Ayasofya' },
        category: 'museum',
        shortDescription: null,
        lat: 40.44,
        lng: 29.73,
      },
    ] as never);

    const response = await get('/api/search?q=yesil');
    expect(response.status).toBe(200);

    // Arama sorgusu YALNIZCA published içerikte (kanonik where).
    const where = (siteFindMany.mock.calls[0]![0] as { where: unknown }).where;
    expect(where).toMatchObject({
      published: true,
      deletedAt: null,
      city: { published: true },
    });

    const body = (await response.json()) as {
      results: { sites: Array<{ slug: string }> };
    };
    expect(body.results.sites.map((s) => s.slug)).toEqual(['yesil-cami']);
  });

  it('q eksik → 400; > 100 karakter → 400 (§8.3 query length limit)', async () => {
    expect((await get('/api/search')).status).toBe(400);
    expect((await get('/api/search?q=')).status).toBe(400);
    expect((await get(`/api/search?q=${'a'.repeat(101)}`)).status).toBe(400);
  });

  it('kontrol karakterli sorgu → 400 (injection hijyeni)', async () => {
    const response = await get('/api/search?q=%00evil'); // \x00
    expect(response.status).toBe(400);
  });

  it("SQL/NoSQL injection denemesi parametrize yüzeyde zararsız — literal aranır", async () => {
    const response = await get('/api/search?q=%27%20OR%201%3D1--'); // ' OR 1=1--
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      query: string;
      results: { sites: unknown[] };
    };
    expect(body.query).toBe("' OR 1=1--");
    expect(body.results.sites).toHaveLength(0);
  });

  it('sıkı rate limit: limit aşımı → 429 + Retry-After (§8.5)', async () => {
    vi.stubEnv('RATE_LIMIT_SEARCH_PER_MIN', '2');
    expect((await get('/api/search?q=a')).status).toBe(200);
    expect((await get('/api/search?q=a')).status).toBe(200);
    const blocked = await get('/api/search?q=a');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).not.toBeNull();
  });

  it('geçersiz citySlug → 400; unpublished citySlug → 404', async () => {
    expect((await get('/api/search?q=a&citySlug=BAD')).status).toBe(400);
    const { prisma: p } = await import('@/lib/db/prisma');
    vi.mocked(p.city.findFirst).mockResolvedValue(null as never);
    expect((await get('/api/search?q=a&citySlug=tarih')).status).toBe(404);
  });
});
