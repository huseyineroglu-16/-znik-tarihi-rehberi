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
import { GET as listSites } from '@/app/api/cities/[citySlug]/sites/route';
import { GET as siteDetail } from '@/app/api/cities/[citySlug]/sites/[siteSlug]/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const cityFindFirst = vi.mocked(prisma.city.findFirst);
const siteFindMany = vi.mocked(prisma.site.findMany);
const siteCount = vi.mocked(prisma.site.count);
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
  supportedLangs: ['tr', 'en'],
  defaultLang: 'tr',
  coverImage: null,
  themeColor: null,
  publishedAt: new Date(),
};

function ctx(slugs: Record<string, string>): { params: Promise<Record<string, string>> } {
  return { params: Promise.resolve(slugs) };
}

function get(path: string, slugs: Record<string, string>): Promise<Response> {
  const request = new NextRequest(`http://localhost${path}`, { method: 'GET' });
  if (slugs.siteSlug !== undefined) {
    return siteDetail(
      request,
      ctx(slugs) as unknown as { params: Promise<{ citySlug: string; siteSlug: string }> },
    ) as Promise<Response>;
  }
  return listSites(
    request,
    ctx(slugs) as unknown as { params: Promise<{ citySlug: string }> },
  ) as Promise<Response>;
}

const PUBLISHED_SITE = {
  slug: 'yesil-cami',
  name: { tr: 'Yeşil Cami', en: 'Green Mosque' },
  category: 'mosque',
  periods: ['ottoman'],
  shortDescription: { tr: 'Kısa', en: 'Short' },
  lat: 40.43,
  lng: 29.72,
  featured: true,
  coverImage: null,
};

describe('GET /api/cities/{citySlug}/sites (spec §8.3, §21.3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    cityFindFirst.mockResolvedValue(CITY as never);
    siteCount.mockResolvedValue(1 as never);
  });

  it('happy path: published şehir + published site listesi', async () => {
    siteFindMany.mockResolvedValue([PUBLISHED_SITE] as never);

    const response = await get('/api/cities/iznik/sites', { citySlug: 'iznik' });
    expect(response.status).toBe(200);

    // Kanonik publishedSitesWhere: site published + soft-delete yok +
    // üst şehir published (draft sızma yok).
    const where = (siteFindMany.mock.calls[0]![0] as { where: Record<string, unknown> }).where;
    expect(where).toMatchObject({
      published: true,
      deletedAt: null,
      cityId: 'city-1',
      city: { published: true },
    });

    const body = (await response.json()) as {
      sites: Array<Record<string, unknown>>;
      pagination: { page: number; pageSize: number; total: number };
    };
    expect(body.sites[0]!.name).toBe('Yeşil Cami');
    expect(body.sites[0]!.id).toBeUndefined();
    expect(body.pagination).toEqual({ page: 1, pageSize: 20, total: 1, totalPages: 1 });
  });

  it("pageSize > 100 → 100'e clamp (§21.3)", async () => {
    siteFindMany.mockResolvedValue([] as never);
    siteCount.mockResolvedValue(0 as never);

    await get('/api/cities/iznik/sites?pageSize=500', { citySlug: 'iznik' });

    expect((siteFindMany.mock.calls[0]![0] as { take?: number }).take).toBe(100);
  });

  it('geçersiz pageSize (0, negatif, string) → 400', async () => {
    expect((await get('/api/cities/iznik/sites?pageSize=0', { citySlug: 'iznik' })).status).toBe(400);
    expect((await get('/api/cities/iznik/sites?page=-2', { citySlug: 'iznik' })).status).toBe(400);
    expect((await get('/api/cities/iznik/sites?pageSize=abc', { citySlug: 'iznik' })).status).toBe(400);
  });

  it("bbox filtresi: geçerli → where'e yansır; geçersiz → 400", async () => {
    siteFindMany.mockResolvedValue([] as never);
    await get('/api/cities/iznik/sites?bbox=29.6,40.35,29.85,40.55', { citySlug: 'iznik' });
    expect((siteFindMany.mock.calls[0]![0] as { where: Record<string, unknown> }).where).toMatchObject({
      lat: { gte: 40.35, lte: 40.55 },
      lng: { gte: 29.6, lte: 29.85 },
    });

    const bad = await get('/api/cities/iznik/sites?bbox=29.6,40.35', { citySlug: 'iznik' });
    expect(bad.status).toBe(400);

    const inverted = await get(
      '/api/cities/iznik/sites?bbox=29.85,40.35,29.6,40.55',
      { citySlug: 'iznik' },
    );
    expect(inverted.status).toBe(400);
  });

  it('unpublished şehir → 404 (§21.3)', async () => {
    cityFindFirst.mockResolvedValue(null as never);
    const response = await get('/api/cities/bursa/sites', { citySlug: 'bursa' });
    expect(response.status).toBe(404);
    expect(siteFindMany).not.toHaveBeenCalled();
  });

  it('draft site detayı → 404 — URL tahminiyle draft erişilemez (§21.3)', async () => {
    siteFindFirst.mockResolvedValue(null as never);
    const response = await get('/api/cities/iznik/sites/gizli-eser', {
      citySlug: 'iznik',
      siteSlug: 'gizli-eser',
    });
    expect(response.status).toBe(404);
    // Sorgu published filtresiyle yapıldı (draft where'de dışlanır).
    expect((siteFindFirst.mock.calls[0]![0] as { where: unknown }).where).toMatchObject({
      published: true,
      deletedAt: null,
      slug: 'gizli-eser',
    });
  });

  it('published site detayı → public alanlar; internal id DÖNMEZ', async () => {
    siteFindFirst.mockResolvedValue({
      ...PUBLISHED_SITE,
      alternativeNames: [],
      longDescription: null,
      story: null,
      childDescription: null,
      address: null,
      visitDurationMin: 30,
      openingHours: null,
      ticket: null,
      accessibility: null,
      restorationStatus: 'NONE',
      gallery: [],
    } as never);

    const response = await get('/api/cities/iznik/sites/yesil-cami', {
      citySlug: 'iznik',
      siteSlug: 'yesil-cami',
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { site: Record<string, unknown> };
    expect(body.site.slug).toBe('yesil-cami');
    expect(body.site.name).toBe('Yeşil Cami');
    expect(body.site.id).toBeUndefined();
    expect(body.site.createdBy).toBeUndefined();
    expect(body.site.moderationStatus).toBeUndefined();
  });

  it('coverImage/gallery CDN allowlist dışı değerleri public response’a taşımaz', async () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.example.test');
    siteFindFirst.mockResolvedValue({
      ...PUBLISHED_SITE,
      coverImage: 'https://evil.example/cover.jpg',
      alternativeNames: [],
      longDescription: null,
      story: null,
      childDescription: null,
      address: null,
      visitDurationMin: null,
      openingHours: null,
      ticket: null,
      accessibility: null,
      restorationStatus: 'NONE',
      gallery: [
        'https://cdn.example.test/good.jpg',
        'https://evil.example/bad.jpg',
      ],
    } as never);
    const response = await get('/api/cities/iznik/sites/yesil-cami', {
      citySlug: 'iznik',
      siteSlug: 'yesil-cami',
    });
    const body = (await response.json()) as { site: Record<string, unknown> };
    expect(body.site.coverImage).toBeUndefined();
    expect(body.site.gallery).toEqual(['https://cdn.example.test/good.jpg']);
  });

  it('geçersiz siteSlug formatı → 400 (§21.3)', async () => {
    const response = await get('/api/cities/iznik/sites/Bad%2FSlug', {
      citySlug: 'iznik',
      siteSlug: 'Bad/Slug',
    });
    expect(response.status).toBe(400);
  });

  it('invalid lang → 400 (§21.3)', async () => {
    const response = await get('/api/cities/iznik/sites?lang=fr', {
      citySlug: 'iznik',
    });
    expect(response.status).toBe(400);
  });
});
