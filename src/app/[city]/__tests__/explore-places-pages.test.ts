import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToReadableStream } from 'react-dom/server';
import type { ReactElement } from 'react';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findFirst: vi.fn(), findMany: vi.fn() },
    site: { findFirst: vi.fn(), findMany: vi.fn() },
    routeTemplate: { findFirst: vi.fn(), findMany: vi.fn() },
    place: { findFirst: vi.fn(), findMany: vi.fn() },
    photoPoint: { findMany: vi.fn() },
    // Rate/Rating system: getSiteRatingStatsBatch → groupBy
    siteRating: { groupBy: vi.fn(), aggregate: vi.fn(), findUnique: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import ExplorePage, {
  generateMetadata as exploreMetadata,
} from '@/app/[city]/kesfet/page';
import FoodPage, {
  generateMetadata as foodMetadata,
} from '@/app/[city]/yemek/page';
import BreakPage, {
  generateMetadata as breakMetadata,
} from '@/app/[city]/mola/page';
import CollectionPage, {
  generateMetadata as collectionMetadata,
} from '@/app/[city]/koleksiyon/page';
import DownloadPage, {
  generateMetadata as downloadMetadata,
} from '@/app/[city]/indir/page';
import { PLACE_CATEGORY_WHITELIST } from '@/components/PlaceListView';

const cityFindFirst = vi.mocked(prisma.city.findFirst);
const siteFindMany = vi.mocked(prisma.site.findMany);
const placeFindMany = vi.mocked(prisma.place.findMany);
const siteRatingGroupBy = vi.mocked(prisma.siteRating.groupBy);

/**
 * /{city}/kesfet, /{city}/yemek, /{city}/mola, /{city}/koleksiyon,
 * /{city}/indir — spec §9.2, §13.1, §12.2, §13.6, §9.5.
 * Kabul kriterleri: kategori filtresi server-side whitelist; dış link
 * http/https + noopener/noreferrer; JSON-LD ItemList sanitized.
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
  coverImage: null,
  themeColor: null,
  publishedAt: new Date('2026-01-01T00:00:00Z'),
};

const SITE_LIST = [
  {
    slug: 'yesil-cami',
    name: { tr: 'Yeşil Cami', en: 'Green Mosque' },
    category: 'cami',
    periods: ['Osmanlı'],
    shortDescription: { tr: 'Simgesel cami.' },
    lat: 40.44,
    lng: 29.72,
    featured: true,
    coverImage: null,
  },
  {
    slug: 'hagia-sophia-iznik',
    name: { tr: 'Ayasofya', en: 'Hagia Sophia' },
    category: 'müze',
    periods: ['Bizans'],
    shortDescription: { tr: 'Müze.' },
    lat: 40.43,
    lng: 29.73,
    featured: false,
    coverImage: null,
  },
];

const FOOD_PLACE = {
  slug: 'cinar-lokanta',
  name: { tr: 'Çınar Lokantası', en: 'Çınar Restaurant' },
  category: 'restaurant',
  tags: ['ev yemeği'],
  description: { tr: 'Geleneksel lokanta.' },
  lat: 40.43,
  lng: 29.71,
  address: 'Merkez Sk.',
  phone: '+902241112233',
  website: 'https://cinar-lokanta.example/',
  priceLevel: 'medium',
  familyFriendly: true,
  outdoor: false,
  indoor: true,
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};

function pageProps<T extends Record<string, string>>(
  params: T,
  searchParams: Record<string, string | string[] | undefined> = {},
) {
  return { params: Promise.resolve(params), searchParams: Promise.resolve(searchParams) };
}

async function render(elementPromise: Promise<unknown>): Promise<string> {
  // PlaceListView async server component olduğu için streaming renderer
  // kullanılır (async bileşenler beklenir, senkron API askıya düşer).
  const stream = await renderToReadableStream(
    (await elementPromise) as unknown as ReactElement,
  );
  return await new Response(stream).text();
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

/** site.findMany mocku: kategori sorgusu (distinct) ve liste sorgusu ayırt eder. */
function mockSiteFindMany() {
  siteFindMany.mockImplementation(
    (async (args?: unknown) => {
      if ((args as { distinct?: unknown } | undefined)?.distinct) {
        return [{ category: 'cami' }, { category: 'müze' }];
      }
      // map SITE_LIST entries to include id for getSiteRatingStatsBatch
      return SITE_LIST.map((s, i) => ({ ...s, id: `site-${i}` }));
    }) as never,
  );
  siteRatingGroupBy.mockResolvedValue([] as never);
}

describe('/{city}/kesfet — kategori filtresi server-side whitelist (spec §9.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    mockSiteFindMany();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('published eserler listelenir + kategori linkleri inşa edilir', async () => {
    const html = await render(ExplorePage(pageProps({ city: 'iznik' })));
    expect(html).toContain('Yeşil Cami');
    expect(html).toContain('Ayasofya');
    expect(html).toContain('kategori=cami');
    expect(html).toContain('Öne çıkan eserler');
  });

  it('whitelistli kategori sorguya girer', async () => {
    await render(ExplorePage(pageProps({ city: 'iznik' }, { kategori: 'cami' })));
    // Filter: exclude distinct calls AND the getSiteRatingStatsBatch call
    // (which has no category field in its where clause)
    const listCalls = siteFindMany.mock.calls.filter(
      ([args]) => {
        const a = args as { where?: Record<string, unknown>; distinct?: unknown } | undefined;
        return !a?.distinct && a?.where?.cityId != null;
      },
    );
    const mainListCall = listCalls[listCalls.length - 1];
    const where = (mainListCall![0] as { where: unknown }).where as Record<string, unknown>;
    expect(where['category']).toBe('cami');
  });

  it('bilinmeyen kategori YOK SAYILIR — serbest string sorguya SIZMAZ', async () => {
    await render(
      ExplorePage(pageProps({ city: 'iznik' }, { kategori: "'; DROP TABLE sites;--" })),
    );
    const listCalls = siteFindMany.mock.calls.filter(
      ([args]) => !(args as { distinct?: unknown }).distinct,
    );
    for (const call of listCalls) {
      const where = (call[0] as { where: unknown }).where as Record<string, unknown>;
      expect(where['category']).toBeUndefined();
      expect(where['published']).toBe(true);
    }
  });

  it('metadata: canonical + x-default', async () => {
    const metadata = await exploreMetadata(pageProps({ city: 'iznik' }));
    expect(metadata.alternates?.canonical).toBe('https://iznik.example/iznik/kesfet');
    const languages = metadata.alternates?.languages as Record<string, string>;
    expect(languages['x-default']).toBe('https://iznik.example/iznik/kesfet');
  });

  it('unpublished şehir → 404', async () => {
    cityFindFirst.mockResolvedValue(null as never);
    await expectNotFound(ExplorePage(pageProps({ city: 'iznik' })));
  });
});

describe('/{city}/yemek ve /{city}/mola — mekan listeleri (spec §9.2, §12.2, §13.6)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    placeFindMany.mockResolvedValue([FOOD_PLACE] as never);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('yemek: kategori whitelist sorguya girer; mekan + güvenli dış link render', async () => {
    const html = await render(FoodPage(pageProps({ city: 'iznik' })));
    expect(html).toContain('Çınar Lokantası');
    expect(html).toContain('href="https://cinar-lokanta.example/"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
    // Sponsor etiket yuvası mevcut (Faz 8 boundary)
    expect(html).toContain('data-sponsor-slot');

    const where = (placeFindMany.mock.calls[0]![0] as { where: unknown }).where as Record<string, unknown>;
    expect(where['category']).toEqual({ in: PLACE_CATEGORY_WHITELIST.food });
    expect(where['published']).toBe(true);
    expect(where['city']).toEqual({ published: true });
  });

  it('yemek: JSON-LD ItemList[Place] sanitized veriden', async () => {
    const html = await render(FoodPage(pageProps({ city: 'iznik' })));
    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(match).not.toBeNull();
    const parsed = JSON.parse(match![1]!) as Record<string, unknown>;
    expect(parsed['@type']).toBe('ItemList');
    const item = (parsed['itemListElement'] as Array<Record<string, unknown>>)[0]!['item'] as Record<string, unknown>;
    expect(item['@type']).toBe('Place');
    expect(item['name']).toBe('Çınar Lokantası');
  });

  it('mola: break kategorileri whitelistlenir', async () => {
    const html = await render(BreakPage(pageProps({ city: 'iznik' })));
    expect(html).toContain('Mola');
    const where = (placeFindMany.mock.calls[0]![0] as { where: unknown }).where as Record<string, unknown>;
    expect(where['category']).toEqual({ in: PLACE_CATEGORY_WHITELIST.break });
  });

  it('javascript: website URLsi <a href> ÜRETMEZ (§9.5)', async () => {
    placeFindMany.mockResolvedValue([
      { ...FOOD_PLACE, website: 'javascript:alert(1)' },
    ] as never);
    const html = await render(FoodPage(pageProps({ city: 'iznik' })));
    expect(html).not.toContain('href="javascript:');
    // Güvenilmez URLde bağlantı düz metne döner (anchor DEĞİL)
    expect(html).toContain('<span>Web sitesi</span>');
    expect(html).not.toContain('href="https://cinar');
  });

  it('mekan adı XSS payloadı renderda encode edilir (§21.4)', async () => {
    placeFindMany.mockResolvedValue([
      { ...FOOD_PLACE, name: { tr: 'Lokanta <img onerror=alert(1) src=x>' } },
    ] as never);
    const html = await render(FoodPage(pageProps({ city: 'iznik' })));
    expect(html).not.toContain('<img onerror');
    expect(html).toContain('&lt;img onerror');
  });

  it('unpublished şehir → 404 (yemek)', async () => {
    cityFindFirst.mockResolvedValue(null as never);
    await expectNotFound(FoodPage(pageProps({ city: 'iznik' })));
  });
});

describe('/{city}/koleksiyon ve /{city}/indir (spec §9.2; Faz 6 yuvaları)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('koleksiyon: açıklama + Faz 6 StorageProvider yuvası; secret YOK', async () => {
    const html = await render(CollectionPage(pageProps({ city: 'iznik' })));
    expect(html).toContain('Koleksiyon');
    expect(html).toContain('data-collection-slot="iznik"');
    // localStorage anahtarı/secret bu fazda render edilmez
    expect(html).not.toContain('localStorage');
  });

  it('indir: açıklama + Faz 6 offline paket yuvası (checksum vaadi)', async () => {
    const html = await render(DownloadPage(pageProps({ city: 'iznik' })));
    expect(html).toContain('Çevrimdışı indir');
    expect(html).toContain('data-offline-packages-slot="iznik"');
    expect(html).toContain('SHA-256');
  });

  it('her ikisi de unpublished şehirde 404', async () => {
    cityFindFirst.mockResolvedValue(null as never);
    await expectNotFound(CollectionPage(pageProps({ city: 'iznik' })));
    await expectNotFound(DownloadPage(pageProps({ city: 'iznik' })));
  });

  it('metadata: yemek/mola/koleksiyon/indir canonical + hreflang + x-default (§13.3)', async () => {
    const cases: Array<[ReturnType<typeof foodMetadata>, string]> = [
      [foodMetadata(pageProps({ city: 'iznik' })), '/iznik/yemek'],
      [breakMetadata(pageProps({ city: 'iznik' })), '/iznik/mola'],
      [collectionMetadata(pageProps({ city: 'iznik' })), '/iznik/koleksiyon'],
      [downloadMetadata(pageProps({ city: 'iznik' })), '/iznik/indir'],
    ];
    for (const [metadataPromise, path] of cases) {
      const metadata = await metadataPromise;
      expect(metadata.alternates?.canonical).toBe(`https://iznik.example${path}`);
      const languages = metadata.alternates?.languages as Record<string, string>;
      expect(languages['tr']).toBe(`https://iznik.example${path}`);
      expect(languages['en']).toBe(`https://iznik.example${path}?lang=en`);
      expect(languages['x-default']).toBe(`https://iznik.example${path}`);
      expect(metadata.openGraph?.url).toBe(`https://iznik.example${path}`);
    }
  });
});
