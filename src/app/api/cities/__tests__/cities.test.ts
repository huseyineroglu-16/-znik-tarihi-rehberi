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
import { GET as listCities } from '@/app/api/cities/route';
import { GET as cityDetail } from '@/app/api/cities/[citySlug]/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const cityFindMany = vi.mocked(prisma.city.findMany);
const cityFindFirst = vi.mocked(prisma.city.findFirst);

const ROUTE_CTX = { params: Promise.resolve({} as Record<string, string>) };

function get(path: string): Promise<Response> {
  const [pathname = '/', search = ''] = path.split('?');
  const segments = pathname.split('/').filter(Boolean); // api/cities/[slug]
  const request = new NextRequest(`http://localhost${pathname}?${search}`, {
    method: 'GET',
  });
  if (segments.length >= 3) {
    // /api/cities/{citySlug}
    return cityDetail(request, {
      params: Promise.resolve({ citySlug: segments[2]! }),
    }) as Promise<Response>;
  }
  return listCities(request, ROUTE_CTX) as Promise<Response>;
}

const PUBLISHED_CITY = {
  id: 'city-1',
  slug: 'iznik',
  name: { tr: 'İznik', en: 'Iznik' },
  country: 'Türkiye',
  centerLat: 40.44,
  centerLng: 29.72,
  defaultZoom: 15,
  boundingBox: { west: 29.6, south: 40.35, east: 29.85, north: 40.55 },
  supportedLangs: ['tr', 'en'],
  defaultLang: 'tr',
  coverImage: null,
  themeColor: null,
  publishedAt: new Date(),
};

describe('GET /api/cities (spec §8.3, §21.3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
  });

  it('yalnızca published şehirler sorgulanır ve internal id DÖNMEZ', async () => {
    cityFindMany.mockResolvedValue([
      { ...PUBLISHED_CITY, themeColor: '#1a7f37' },
    ] as never);

    const response = await get('/api/cities');
    expect(response.status).toBe(200);

    // Kanonik publishedCityWhere kullanıldı (draft sızma yok).
    expect((cityFindMany.mock.calls[0]![0] as { where: unknown }).where).toEqual({ published: true });

    const body = (await response.json()) as { cities: Array<Record<string, unknown>> };
    expect(body.cities).toHaveLength(1);
    expect(body.cities[0]!.slug).toBe('iznik');
    expect(body.cities[0]!.name).toBe('İznik');
    expect(body.cities[0]!.id).toBeUndefined();
    expect(body.cities[0]!.publishedAt).toBeUndefined();
  });

  it('lang=en → İngilizce çeviri', async () => {
    cityFindMany.mockResolvedValue([PUBLISHED_CITY] as never);
    const response = await get('/api/cities?lang=en');
    const body = (await response.json()) as { cities: Array<{ name: string }> };
    expect(body.cities[0]!.name).toBe('Iznik');
  });

  it('invalid lang → 400 (§21.3)', async () => {
    const response = await get('/api/cities?lang=de');
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('INVALID_LANGUAGE');
  });

  it('unpublished şehir detayı → 404 (§21.3)', async () => {
    cityFindFirst.mockResolvedValue(null as never);
    const response = await get('/api/cities/tarih');
    expect(response.status).toBe(404);
  });

  it('published şehir detayı → public alanlar', async () => {
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    const response = await get('/api/cities/iznik');
    expect(response.status).toBe(200);
    const body = (await response.json()) as { city: Record<string, unknown> };
    expect(body.city.slug).toBe('iznik');
    expect(body.city.boundingBox).toEqual(PUBLISHED_CITY.boundingBox);
    expect(body.city.id).toBeUndefined();
  });

  it('şehir coverImage CDN allowlist dışındaysa public response’tan drop edilir', async () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.example.test');
    cityFindFirst.mockResolvedValue({
      ...PUBLISHED_CITY,
      coverImage: 'https://evil.example/cover.jpg',
    } as never);
    const response = await get('/api/cities/iznik');
    const body = (await response.json()) as { city: Record<string, unknown> };
    expect(body.city.coverImage).toBeUndefined();
  });

  it('geçersiz citySlug formatı → 400 (§21.3 invalid slug)', async () => {
    const response = await get('/api/cities/Invalid_SLUG');
    expect(response.status).toBe(400);
  });

  it('rezerve slug (api) → 400', async () => {
    const response = await get('/api/cities/api');
    expect(response.status).toBe(400);
  });
});
