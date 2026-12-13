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
    // Rate/Rating system: getSiteRatingStatsBatch → groupBy
    siteRating: { groupBy: vi.fn(), aggregate: vi.fn(), findUnique: vi.fn() },
  },
}));

vi.mock('next/navigation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/navigation')>();
  return {
    ...actual,
    useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
  };
});

import { prisma } from '@/lib/db/prisma';
import RoutesPage, {
  generateMetadata as routesMetadata,
} from '@/app/[city]/rota/page';
import RouteDetailPage, {
  generateMetadata as routeDetailMetadata,
} from '@/app/[city]/rota/[slug]/page';
import RouteCreatePage from '@/app/[city]/rota/olustur/page';
import { toNavigatorStops } from '@/components/route-builder/RouteBuilderClient';

const cityFindFirst = vi.mocked(prisma.city.findFirst);
const routeFindFirst = vi.mocked(prisma.routeTemplate.findFirst);
const routeFindMany = vi.mocked(prisma.routeTemplate.findMany);
const siteFindMany = vi.mocked(prisma.site.findMany);
const siteRatingGroupBy = vi.mocked(prisma.siteRating.groupBy);

/**
 * /{city}/rota, /{city}/rota/{slug}, /{city}/rota/olustur — spec §9.2, §13.1,
 * §13.2, §13.6. Kabul kriterleri: draft rota 404; duraklar sıralı +
 * transport whitelist etiketi; rezerve slug (`olustur`) dinamik segmentte
 * reddedilir (statik önceliğe güvenilmez — savunma derinliği).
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

const ROUTE_LIST = [
  {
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
  },
];

const ROUTE_DETAIL = {
  ...ROUTE_LIST[0]!,
  stops: [
    {
      order: 2,
      visitTimeMin: 20,
      note: { tr: 'İkinci durak.', en: 'Second stop.' },
      site: { slug: 'istanbul-kapisi', name: { tr: 'İstanbul Kapısı' }, lat: 40.45, lng: 29.73 },
      place: null,
      photoPoint: null,
    },
    {
      order: 1,
      visitTimeMin: 10,
      note: null,
      site: { slug: 'yesil-cami', name: { tr: 'Yeşil Cami' }, lat: 40.44, lng: 29.72 },
      place: null,
      photoPoint: null,
    },
    {
      order: 3,
      visitTimeMin: null,
      note: null,
      site: null,
      place: { slug: 'cinar-lokanta', name: { tr: 'Çınar Lokantası' }, lat: 40.43, lng: 29.71 },
      photoPoint: null,
    },
  ],
};

function pageProps<T extends Record<string, string>>(
  params: T,
  searchParams: Record<string, string | string[] | undefined> = {},
) {
  return { params: Promise.resolve(params), searchParams: Promise.resolve(searchParams) };
}

async function render(elementPromise: Promise<unknown>): Promise<string> {
  return renderToStaticMarkup((await elementPromise) as unknown as ReactElement);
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

describe('/{city}/rota — liste (spec §9.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    routeFindMany.mockResolvedValue(ROUTE_LIST as never);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('published rotalar listelenir + transport whitelist etiketi', async () => {
    const html = await render(RoutesPage(pageProps({ city: 'iznik' })));
    expect(html).toContain('Surlar Turu');
    expect(html).toContain('Yürüyüş'); // WALKING → sabit etiket (§7.10)
    expect(html).toContain('href="/iznik/rota/surlar-turu"');
    expect(html).toContain('href="/iznik/rota/olustur"');
  });

  it('metadata: canonical + hreflang + x-default', async () => {
    const metadata = await routesMetadata(pageProps({ city: 'iznik' }));
    expect(metadata.alternates?.canonical).toBe('https://iznik.example/iznik/rota');
    const languages = metadata.alternates?.languages as Record<string, string>;
    expect(languages['en']).toBe('https://iznik.example/iznik/rota?lang=en');
    expect(languages['x-default']).toBe('https://iznik.example/iznik/rota');
  });

  it('unpublished şehir → 404', async () => {
    cityFindFirst.mockResolvedValue(null as never);
    await expectNotFound(RoutesPage(pageProps({ city: 'iznik' })));
  });
});

describe('/{city}/rota/{slug} — detay (spec §9.2, §13.6)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    // Mock, Prisma'nın `orderBy: { order: 'asc' }` semantiğini uygular
    // (sayfa durak sıralamasını DB sıralamasından alır).
    routeFindFirst.mockImplementation(
      (async (args?: unknown) => {
        const direction =
          (args as { orderBy?: { order?: string } } | undefined)?.orderBy?.order === 'desc'
            ? -1
            : 1;
        const stops = [...ROUTE_DETAIL.stops].sort((a, b) => (a.order - b.order) * direction);
        return { ...ROUTE_DETAIL, stops };
      }) as never,
    );
  });
  afterEach(() => vi.unstubAllEnvs());

  it('duraklar sıralı liste; eser durağı internal link; JSON-LD TouristTrip', async () => {
    const html = await render(RouteDetailPage(pageProps({ city: 'iznik', slug: 'surlar-turu' })));
    expect(html).toContain('<ol class="stop-list">');
    // Sıralama: order 1 (Yeşil Cami) İstanbul Kapısı'ndan ÖNCE
    const camiIdx = html.indexOf('Yeşil Cami</a>');
    const kapiIdx = html.indexOf('İstanbul Kapısı</a>');
    expect(camiIdx).toBeGreaterThan(-1);
    expect(kapiIdx).toBeGreaterThan(camiIdx);
    expect(html).toContain('href="/iznik/eser/yesil-cami"');
    expect(html).toContain('Çınar Lokantası');

    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(match).not.toBeNull();
    const parsed = JSON.parse(match![1]!) as Record<string, unknown>;
    expect(parsed['@type']).toBe('TouristTrip');
    const items = parsed['itemListElement'] as Array<Record<string, unknown>>;
    expect(items).toHaveLength(3);
    expect(items[0]!['position']).toBe(1);
  });

  it('metadata: canonical + x-default (§13.3)', async () => {
    const metadata = await routeDetailMetadata(
      pageProps({ city: 'iznik', slug: 'surlar-turu' }),
    );
    expect(metadata.alternates?.canonical).toBe(
      'https://iznik.example/iznik/rota/surlar-turu',
    );
    const languages = metadata.alternates?.languages as Record<string, string>;
    expect(languages['x-default']).toBe('https://iznik.example/iznik/rota/surlar-turu');
  });

  it('kanonik published where + durak filtresi (draft hedef durak DÖNMEZ)', async () => {
    await render(RouteDetailPage(pageProps({ city: 'iznik', slug: 'surlar-turu' })));
    const call = routeFindFirst.mock.calls[0]![0] as {
      where: Record<string, unknown>;
      select: { stops?: { where?: Record<string, unknown> } };
    };
    expect(call.where['published']).toBe(true);
    expect(call.where['city']).toEqual({ published: true });
    // Durak where'i kanonik published helper'lardan inşa edilmiş olmalı:
    // serbest `published: true` literal'i guard testi zaten yasaklar.
    expect(call.select.stops?.where).toBeDefined();
  });

  it('draft/unpublished rota → 404 (URL tahminiyle erişilemez)', async () => {
    routeFindFirst.mockResolvedValue(null as never);
    await expectNotFound(RouteDetailPage(pageProps({ city: 'iznik', slug: 'taslak-rota' })));
  });

  it('rezerve slug `olustur` dinamik segmentte REDDEDİLİR (savunma derinliği)', async () => {
    await expectNotFound(RouteDetailPage(pageProps({ city: 'iznik', slug: 'olustur' })));
    expect(routeFindFirst).not.toHaveBeenCalled();
  });

  it('geçersiz slug formatı → 404', async () => {
    await expectNotFound(RouteDetailPage(pageProps({ city: 'iznik', slug: 'Bad_Slug' })));
  });
});

describe('/{city}/rota/olustur — rota oluşturma (T8: seçim → RouteNavigator)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    // site.findMany is called by listPublishedSites (with SITE_LIST_SELECT
    // which now includes id) AND by getSiteRatingStatsBatch (defense-in-depth
    // published filter). Mock data must include id for rating lookup.
    siteFindMany.mockResolvedValue([
      {
        id: 'site-1',
        slug: 'yesil-cami',
        name: { tr: 'Yeşil Cami', en: 'Green Mosque' },
        category: 'cami',
        periods: [],
        shortDescription: { tr: 'x' },
        lat: 1,
        lng: 2,
        featured: true,
        coverImage: null,
      },
    ] as never);
    // Default: no ratings
    siteRatingGroupBy.mockResolvedValue([] as never);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('published eserler seçim listesine gelir; seçim client-side (servera veri YOK)', async () => {
    const html = await render(RouteCreatePage(pageProps({ city: 'iznik' })));
    expect(html).toContain('Yeşil Cami');
    expect(html).toContain('type="checkbox"');
    // Tek geçerli eser → "Rotayı Oluştur" devre dışı (server 2..25 sınırı)
    expect(html).toContain('disabled');
    // Yalnız published eserler sorgulandı
    const where = (siteFindMany.mock.calls[0]![0] as { where: unknown }).where as Record<string, unknown>;
    expect(where['published']).toBe(true);
    // No ratings yet → fallback ☆☆☆☆☆ (0)
    expect(html).toContain('☆☆☆☆☆');
    expect(html).toContain('(0)');
  });

  it('yıldız puanları seçim listesinde gösterilir (ratingAverage/ratingCount)', async () => {
    // Override the default empty ratings: site-1 has 4.2 avg from 15 votes
    siteRatingGroupBy.mockResolvedValue([
      { siteId: 'site-1', _avg: { score: 4.2 }, _count: 15 },
    ] as never);
    const html = await render(RouteCreatePage(pageProps({ city: 'iznik' })));
    // Should show 4 filled + 1 empty star: ★★★★☆ (15)
    expect(html).toContain('★★★★');
    expect(html).toContain('☆');
    expect(html).toContain('(15)');
    // rating-badge CSS class should be present
    expect(html).toContain('rating-badge');
  });

  it('seçim ekranı: full-viewport harita + sheet; GPS ipucu + Mapbox gizlilik notu (default provider)', async () => {
    // ROUTING_PROVIDER verilmez → default mapbox-directions (ADR-0010)
    const html = await render(RouteCreatePage(pageProps({ city: 'iznik' })));
    // AppBar üst çubuğu kaldırıldı (harita tam ekran arkada)
    expect(html).not.toContain('app-bar');
    expect(html).not.toContain('app-bar__back');
    // Sağ üstteki Koleksiyon ve İndir butonları kaldırıldı (temiz navigasyon alanı)
    expect(html).not.toContain('city-top-actions');
    expect(html).not.toContain('href="/iznik/koleksiyon"');
    expect(html).not.toContain('href="/iznik/indir"');
    // Tek haritalı akış düzeni (city-home deseni)
    expect(html).toContain('route-builder-flow');
    expect(html).toContain('route-builder-sheet');
    expect(html).toContain('data-map-slot="iznik"');
    // Şehir markerları (getCityMapData — ev sahibi parite) MapView'e gider
    expect(html).toContain('Rotayı Oluştur');
    expect(html).toContain('izin vermezseniz rota ilk duraktan başlar');
    expect(html).toContain('Mapbox');
    // Test başlangıç konumu KALDIRILDI — sabit koordinat etiketi YOK
    expect(html).not.toContain('Test başlangıç konumu');
  });

  it('NEGATİF: local provider → Mapbox notu YOK (yanlış bilgilendirme olmaz); yaklaşık rota notu var', async () => {
    vi.stubEnv('ROUTING_PROVIDER', 'local');
    const html = await render(RouteCreatePage(pageProps({ city: 'iznik' })));
    expect(html).not.toContain('Mapbox');
    expect(html).toContain('yaklaşık');
    expect(html).toContain('üçüncü tarafa iletilmez');
  });

  it('unpublished şehir → 404', async () => {
    cityFindFirst.mockResolvedValue(null as never);
    await expectNotFound(RouteCreatePage(pageProps({ city: 'iznik' })));
  });
});

describe('toNavigatorStops — Navigator durağı üretimi (fail-closed)', () => {
  const SITES = [
    { slug: 'a', name: 'A', lat: 40.44, lng: 29.72 },
    { slug: 'b', name: 'B', lat: 40.45, lng: 29.73 },
    // Geçersiz koordinat → seçilse bile durak OLAMAZ
    { slug: 'bad', name: 'Bad', lat: Number.NaN, lng: 29.72 },
    { slug: 'nocoord', name: 'NoCoord' },
  ];

  it('POZİTİF: yalnız seçili + geçerli koordinatlı eserler Navigator durağı olur', () => {
    const stops = toNavigatorStops(SITES, new Set(['a', 'b', 'bad', 'nocoord']));
    expect(stops).toEqual([
      { id: 'a', name: 'A', lat: 40.44, lng: 29.72 },
      { id: 'b', name: 'B', lat: 40.45, lng: 29.73 },
    ]);
  });

  it('NEGATİF: seçim yok → boş dizi; bozuk koordinat tek başına ATLANIR', () => {
    expect(toNavigatorStops(SITES, new Set())).toEqual([]);
    expect(toNavigatorStops(SITES, new Set(['bad']))).toEqual([]);
  });
});
