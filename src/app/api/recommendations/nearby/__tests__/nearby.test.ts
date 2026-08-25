import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findFirst: vi.fn() },
    place: { findMany: vi.fn() },
  },
}));

import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { GET as nearby } from '@/app/api/recommendations/nearby/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const cityFindFirst = vi.mocked(prisma.city.findFirst);
const placeFindMany = vi.mocked(prisma.place.findMany);

const CITY = {
  id: 'city-1',
  slug: 'iznik',
  name: { tr: 'İznik' },
  country: 'TR',
  centerLat: 40.44,
  centerLng: 29.72,
  defaultZoom: 15,
  boundingBox: { west: 29.6, south: 40.35, east: 29.8, north: 40.5 },
  supportedLangs: ['tr', 'en'],
  defaultLang: 'tr',
  coverImage: null,
  themeColor: null,
  publishedAt: new Date(),
};

function placeRecord(o: Record<string, unknown> = {}) {
  return {
    id: 'place-1',
    slug: 'place-1',
    name: { tr: 'Mekan', en: 'Place' },
    category: 'restaurant',
    lat: 40.4401,
    lng: 29.7201,
    openingHours: null,
    familyFriendly: false,
    outdoor: false,
    indoor: false,
    toilet: false,
    parking: false,
    sponsorships: [],
    ...o,
  };
}

function request(query: string): NextRequest {
  return new NextRequest(`http://localhost/api/recommendations/nearby${query}`);
}

const ROUTE_CTX = { params: Promise.resolve({}) };

describe('GET /api/recommendations/nearby (spec §8.3, §12, §21.7)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    cityFindFirst.mockResolvedValue(CITY as never);
    placeFindMany.mockResolvedValue([] as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('200: geçerli sorgu — yayınlanmış mekanlar kanonik published where ile', async () => {
    placeFindMany.mockResolvedValue([
      placeRecord({
        sponsorships: [{
          id: 'sp-1',
          label: { tr: 'Sponsorlu', en: 'Sponsored' },
          campaign: null,
          active: true,
          startDate: new Date('2026-01-01T00:00:00.000Z'),
          endDate: new Date('2099-01-01T00:00:00.000Z'),
          priority: 0,
          radiusMeters: 800,
        }],
      }),
    ] as never);

    const response = await nearby(
      request('?citySlug=iznik&lat=40.44&lng=29.72&type=food&lang=en'),
      ROUTE_CTX,
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      results: Array<Record<string, unknown>>;
      sponsoredCount: number;
    };
    expect(body.results).toHaveLength(1);
    expect(body.results[0]!.sponsored).toBe(true);
    expect(body.results[0]!.label).toBe('Sponsored'); // lang=en etiketi
    expect(body.sponsoredCount).toBe(1);

    // Kanonik published filtresi kullanıldı (yerel where kopyası YOK)
    const where = placeFindMany.mock.calls[0]![0]!.where as Record<string, unknown>;
    expect(where.published).toBe(true);
    expect(where.cityId).toBe('city-1');
  });

  it('yanıt yalnızca gerekli alanlar — phone/website/internal alan YOK', async () => {
    placeFindMany.mockResolvedValue([placeRecord()] as never);
    const response = await nearby(
      request('?citySlug=iznik&lat=40.44&lng=29.72&type=food'),
      ROUTE_CTX,
    );
    const body = (await response.json()) as { results: Record<string, unknown>[] };
    expect(Object.keys(body.results[0]!).sort()).toEqual(
      ['category', 'distanceMeters', 'id', 'lat', 'lng', 'name', 'openNow', 'slug', 'sponsored'].sort(),
    );
  });

  it('§12.1: boost parametresi → 400 (client sponsor kontrolü YOK)', async () => {
    const response = await nearby(
      request('?citySlug=iznik&lat=40.44&lng=29.72&type=food&boost=999'),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
    expect(placeFindMany).not.toHaveBeenCalled();
  });

  it('geçersiz type → 400', async () => {
    const response = await nearby(
      request('?citySlug=iznik&lat=40.44&lng=29.72&type=hotel'),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('eksik zorunlu parametre → 400', async () => {
    const response = await nearby(request('?citySlug=iznik&lat=40.44&type=food'), ROUTE_CTX);
    expect(response.status).toBe(400);
  });

  it('limit üst sınır aşımı → 400 (§12.3 bounded)', async () => {
    const response = await nearby(
      request('?citySlug=iznik&lat=40.44&lng=29.72&type=food&limit=51'),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('unpublished/unknown şehir → 404 (varlık sızdırmaz)', async () => {
    cityFindFirst.mockResolvedValue(null as never);
    const response = await nearby(
      request('?citySlug=gelinlik&lat=40.44&lng=29.72&type=food'),
      ROUTE_CTX,
    );
    expect(response.status).toBe(404);
  });

  it('§21.7: showSponsored=false → sponsorlu sonuç etiketsiz döner', async () => {
    placeFindMany.mockResolvedValue([
      placeRecord({
        sponsorships: [{
          id: 'sp-1',
          label: { tr: 'Sponsorlu' },
          campaign: null,
          active: true,
          startDate: new Date('2026-01-01T00:00:00.000Z'),
          endDate: new Date('2099-01-01T00:00:00.000Z'),
          priority: 0,
          radiusMeters: 800,
        }],
      }),
    ] as never);
    const response = await nearby(
      request('?citySlug=iznik&lat=40.44&lng=29.72&type=food&showSponsored=false'),
      ROUTE_CTX,
    );
    const body = (await response.json()) as { results: Array<Record<string, unknown>>; sponsoredCount: number };
    expect(body.results[0]!.sponsored).toBe(false);
    expect(body.results[0]!.label).toBeUndefined();
    expect(body.sponsoredCount).toBe(0);
  });

  it('rate limit aşımda 429 + Retry-After (§8.5)', async () => {
    process.env.RATE_LIMIT_PUBLIC_READ_PER_MIN = '2';
    let last: Response | undefined;
    for (let i = 0; i < 3; i += 1) {
      last = await nearby(
        request('?citySlug=iznik&lat=40.44&lng=29.72&type=food'),
        ROUTE_CTX,
      );
    }
    delete process.env.RATE_LIMIT_PUBLIC_READ_PER_MIN;
    expect(last!.status).toBe(429);
    expect(last!.headers.get('retry-after')).not.toBeNull();
  });
});
