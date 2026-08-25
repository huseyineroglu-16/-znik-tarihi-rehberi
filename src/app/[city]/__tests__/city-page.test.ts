import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findFirst: vi.fn(), findMany: vi.fn() },
    site: { findFirst: vi.fn(), findMany: vi.fn() },
    routeTemplate: { findFirst: vi.fn(), findMany: vi.fn() },
    place: { findFirst: vi.fn(), findMany: vi.fn() },
    photoPoint: { findMany: vi.fn() },
    // Faz 6: harita yuvası (getCityMapData) mapModel3D sorgular
    mapModel3D: { findMany: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import CityPage, { generateMetadata } from '@/app/[city]/page';

const cityFindFirst = vi.mocked(prisma.city.findFirst);
const siteFindMany = vi.mocked(prisma.site.findMany);
const routeFindMany = vi.mocked(prisma.routeTemplate.findMany);
const photoPointFindMany = vi.mocked(prisma.photoPoint.findMany);

/**
 * /{city} şehir ana sayfası — spec §9.2, §13.1, §13.3, §13.7, §21.3.
 * Kabul kriterleri: unpublished şehir 404; canonical/hreflang/x-default;
 * og:image yalnız CDN; invalid lang güvenli fallback.
 */

const PUBLISHED_CITY = {
  id: 'city-1',
  slug: 'iznik',
  name: { tr: 'İznik', en: 'Iznik' },
  country: 'Türkiye',
  centerLat: 40.44,
  centerLng: 29.72,
  defaultZoom: 15,
  boundingBox: {},
  supportedLangs: ['tr', 'en'],
  defaultLang: 'tr',
  coverImage: 'https://cdn.iznik.example/iznik-kapak.jpg',
  themeColor: null,
  publishedAt: new Date('2026-01-01T00:00:00Z'),
};

const FEATURED_SITE = {
  slug: 'yesil-cami',
  name: { tr: 'Yeşil Cami', en: 'Green Mosque' },
  category: 'cami',
  periods: ['Osmanlı'],
  shortDescription: { tr: 'Simgesel cami.', en: 'Iconic mosque.' },
  lat: 40.44,
  lng: 29.72,
  featured: true,
  coverImage: 'https://cdn.iznik.example/yesil-cami.jpg',
};

const ROUTE = {
  slug: 'surlar-turu',
  name: { tr: 'Surlar Turu', en: 'Walls Tour' },
  description: { tr: 'Surlar boyunca yürüyüş.', en: 'Walk along the walls.' },
  theme: 'tarih',
  transport: 'WALKING',
  durationMin: 90,
  difficulty: 'kolay',
  accessible: true,
  featured: true,
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};

const PHOTO_POINT = {
  name: { tr: 'Göl kenarı', en: 'Lakeside' },
  description: { tr: 'Gün batımı.', en: 'Sunset.' },
  lat: 40.43,
  lng: 29.71,
  bestTime: 'gün batımı',
  bestAngle: 'batı',
};

function pageProps(city: string, searchParams: Record<string, string | string[] | undefined> = {}) {
  return {
    params: Promise.resolve({ city }),
    searchParams: Promise.resolve(searchParams),
  };
}

async function renderPage(city: string, searchParams?: Record<string, string | string[] | undefined>) {
  const element = (await CityPage(pageProps(city, searchParams))) as unknown as ReactElement;
  return renderToStaticMarkup(element);
}

function expectNotFound(promise: Promise<unknown>): Promise<void> {
  return promise.then(
    () => {
      throw new Error('beklenen 404 atılmadı');
    },
    (error: Error & { digest?: string }) => {
      expect(error.digest).toBe('NEXT_HTTP_ERROR_FALLBACK;404');
    },
  );
}

describe('/{city} şehir ana sayfası — pozitif (spec §9.2, §13.1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.iznik.example');
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    siteFindMany.mockResolvedValue([FEATURED_SITE] as never);
    routeFindMany.mockResolvedValue([ROUTE] as never);
    photoPointFindMany.mockResolvedValue([PHOTO_POINT] as never);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('published şehir render edilir: eser/rota/foto noktası + harita yuvası', async () => {
    const html = await renderPage('iznik');
    expect(html).toContain('İznik');
    expect(html).toContain('Yeşil Cami');
    expect(html).toContain('Surlar Turu');
    expect(html).toContain('Göl kenarı');
    // Faz 6 harita yuvası (map-3d-pwa boundary) mevcut
    expect(html).toContain('data-map-slot="iznik"');
    // Kanonik published filtreleri kullanıldı (draft sızma yok)
    expect((cityFindFirst.mock.calls[0]![0] as { where: unknown }).where).toEqual({
      slug: 'iznik',
      published: true,
    });
    const sitesWhere = (siteFindMany.mock.calls[0]![0] as { where: unknown }).where as Record<string, unknown>;
    expect(sitesWhere['published']).toBe(true);
    expect(sitesWhere['deletedAt']).toBeNull();
    expect(sitesWhere['city']).toEqual({ published: true });
  });

  it('metadata: canonical + hreflang (tr/en) + x-default trusted originden (§13.3)', async () => {
    const metadata = await generateMetadata(pageProps('iznik'));
    expect(metadata.alternates?.canonical).toBe('https://iznik.example/iznik');
    const languages = metadata.alternates?.languages as Record<string, string>;
    expect(languages['tr']).toBe('https://iznik.example/iznik');
    expect(languages['en']).toBe('https://iznik.example/iznik?lang=en');
    expect(languages['x-default']).toBe('https://iznik.example/iznik');
    expect(metadata.openGraph?.url).toBe('https://iznik.example/iznik');
  });

  it('og:image yalnız CDN allowlistten gelir (§13.7)', async () => {
    cityFindFirst.mockResolvedValue({
      ...PUBLISHED_CITY,
      coverImage: 'https://evil.example/kapak.jpg',
    } as never);
    const metadata = await generateMetadata(pageProps('iznik'));
    expect(metadata.openGraph?.images).toBeUndefined();
  });

  it('og:image CDN URLsi kabul edilir', async () => {
    const metadata = await generateMetadata(pageProps('iznik'));
    expect(metadata.openGraph?.images).toEqual([
      { url: 'https://cdn.iznik.example/iznik-kapak.jpg' },
    ]);
  });

  it('lang=en → İngilizce içerik + ?lang=en canonical', async () => {
    const html = await renderPage('iznik', { lang: 'en' });
    expect(html).toContain('Featured sites');
    expect(html).toContain('Green Mosque');
    const metadata = await generateMetadata(pageProps('iznik', { lang: 'en' }));
    expect(metadata.alternates?.canonical).toBe('https://iznik.example/iznik?lang=en');
  });
});

describe('/{city} — negatif güvenlik (spec §13.2, §21.3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('unpublished şehir (DB null) → 404', async () => {
    cityFindFirst.mockResolvedValue(null as never);
    await expectNotFound(CityPage(pageProps('iznik')));
  });

  it('rezerve slug (api) → DB çağrısı OLMADAN 404', async () => {
    await expectNotFound(CityPage(pageProps('api')));
    expect(cityFindFirst).not.toHaveBeenCalled();
  });

  it('geçersiz slug formatı (path traversal / encoded bypass) → 404', async () => {
    await expectNotFound(CityPage(pageProps('..%2Fadmin')));
    await expectNotFound(CityPage(pageProps('Invalid_SLUG')));
    expect(cityFindFirst).not.toHaveBeenCalled();
  });

  it('invalid lang yok sayılır → varsayılan dilde render (sayfa yüzeyi kararı)', async () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.iznik.example');
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    siteFindMany.mockResolvedValue([FEATURED_SITE] as never);
    routeFindMany.mockResolvedValue([] as never);
    photoPointFindMany.mockResolvedValue([] as never);
    const html = await renderPage('iznik', { lang: 'de' });
    // Türkçe (varsayılan) içerik render — 400 değil, güvenli fallback
    expect(html).toContain('Öne çıkan eserler');
    expect(html).toContain('Yeşil Cami');
  });
});
