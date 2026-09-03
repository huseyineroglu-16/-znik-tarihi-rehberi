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
    // Rate/Rating system: getSiteRatingStats → aggregate + findUnique
    siteRating: { aggregate: vi.fn(), findUnique: vi.fn(), groupBy: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import SiteDetailPage, { generateMetadata } from '@/app/[city]/eser/[slug]/page';

const cityFindFirst = vi.mocked(prisma.city.findFirst);
const siteFindFirst = vi.mocked(prisma.site.findFirst);
const siteRatingAggregate = vi.mocked(prisma.siteRating.aggregate);
const siteRatingFindUnique = vi.mocked(prisma.siteRating.findUnique);

/**
 * /{city}/eser/{slug} eser detay — spec §9.2, §13.2, §13.3, §13.6, §13.7, §21.4.
 * Kabul kriterleri: draft 404; translation XSS render'da encode; JSON-LD
 * `</script>` escape; canonical/hreflang/x-default; og:image/gallery CDN-only.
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

const PUBLISHED_SITE = {
  slug: 'yesil-cami',
  name: { tr: 'Yeşil Cami', en: 'Green Mosque' },
  alternativeNames: ['Yeşil Cami'],
  category: 'cami',
  periods: ['Osmanlı'],
  shortDescription: { tr: 'Simgesel cami.', en: 'Iconic mosque.' },
  longDescription: { tr: 'Uzun açıklama.', en: 'Long description.' },
  story: { tr: 'Hikâye.', en: 'Story.' },
  childDescription: { tr: 'Çocuklar için.', en: 'For children.' },
  lat: 40.4401,
  lng: 29.7201,
  address: 'Yeşil Cami Sk. No:1',
  visitDurationMin: 30,
  openingHours: { tr: 'Her gün 09:00–18:00', en: 'Daily 09:00–18:00' },
  ticket: { tr: 'Ücretsiz', en: 'Free' },
  accessibility: {},
  restorationStatus: 'RESTORED',
  featured: true,
  metaTitle: null,
  metaDescription: null,
  coverImage: 'https://cdn.iznik.example/yesil-cami.jpg',
  gallery: [
    'https://cdn.iznik.example/g1.jpg',
    'https://evil.example/g2.jpg',
    'javascript:alert(1)',
  ],
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  models: [{ id: 'm1', name: { tr: 'Model' }, posterUrl: 'https://cdn.iznik.example/m.jpg' }],
  audios: [{ id: 'a1', lang: 'tr', type: 'STORY', title: { tr: 'Anlatım' } }],
};

function pageProps(
  city: string,
  slug: string,
  searchParams: Record<string, string | string[] | undefined> = {},
) {
  return {
    params: Promise.resolve({ city, slug }),
    searchParams: Promise.resolve(searchParams),
  };
}

async function renderPage(
  city: string,
  slug: string,
  searchParams?: Record<string, string | string[] | undefined>,
) {
  const element = (await SiteDetailPage(pageProps(city, slug, searchParams))) as unknown as ReactElement;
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

/** HTML'den escape'li JSON-LD script içeriğini çıkarır. */
function extractJsonLd(html: string): string {
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  expect(match).not.toBeNull();
  return match![1]!;
}

describe('/{city}/eser/{slug} — pozitif (spec §9.2, §13.6)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.iznik.example');
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    siteFindFirst.mockResolvedValue(PUBLISHED_SITE as never);
    siteRatingAggregate.mockResolvedValue({ _avg: { score: null }, _count: 0 } as never);
    siteRatingFindUnique.mockResolvedValue(null as never);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('published eser render: içerik + ziyaret bilgisi + ses/3D yuvaları + JSON-LD', async () => {
    const html = await renderPage('iznik', 'yesil-cami');
    expect(html).toContain('Yeşil Cami');
    expect(html).toContain('Simgesel cami.');
    expect(html).toContain('Yeşil Cami Sk. No:1');
    expect(html).toContain('data-audio-slot');
    expect(html).toContain('data-model3d-slot');

    const jsonLd = extractJsonLd(html);
    const parsed = JSON.parse(jsonLd) as Record<string, unknown>;
    expect(parsed['@type']).toBe('TouristAttraction');
    expect(parsed['name']).toBe('Yeşil Cami');
    expect((parsed['geo'] as Record<string, number>)['latitude']).toBe(40.4401);
  });

  it('gallery yalnız CDN allowlist URLlerini render eder (§13.7/§9.1)', async () => {
    const html = await renderPage('iznik', 'yesil-cami');
    // next/image optimizasyonu URLyi yüzde-kodlar; CDN görseli render edilir
    expect(html).toContain('cdn.iznik.example%2Fg1.jpg');
    expect(html).not.toContain('evil.example');
    expect(html).not.toContain('javascript:alert(1)');
  });

  it('metadata: canonical + hreflang + x-default; metaTitle önceliği (§13.3, §13.7)', async () => {
    siteFindFirst.mockResolvedValue({
      ...PUBLISHED_SITE,
      metaTitle: 'Yeşil Cami — İznik',
      metaDescription: 'Özel meta açıklaması.',
    } as never);
    const metadata = await generateMetadata(pageProps('iznik', 'yesil-cami'));
    expect(metadata.title).toBe('Yeşil Cami — İznik');
    expect(metadata.description).toBe('Özel meta açıklaması.');
    expect(metadata.alternates?.canonical).toBe('https://iznik.example/iznik/eser/yesil-cami');
    const languages = metadata.alternates?.languages as Record<string, string>;
    expect(languages['tr']).toBe('https://iznik.example/iznik/eser/yesil-cami');
    expect(languages['en']).toBe('https://iznik.example/iznik/eser/yesil-cami?lang=en');
    expect(languages['x-default']).toBe('https://iznik.example/iznik/eser/yesil-cami');
    expect(metadata.openGraph?.images).toEqual([
      { url: 'https://cdn.iznik.example/yesil-cami.jpg' },
    ]);
  });

  it('og:image CDN dışı domainse DÜŞÜRÜLÜR (§13.7)', async () => {
    siteFindFirst.mockResolvedValue({
      ...PUBLISHED_SITE,
      coverImage: 'https://evil.example/kapak.jpg',
    } as never);
    const metadata = await generateMetadata(pageProps('iznik', 'yesil-cami'));
    expect(metadata.openGraph?.images).toBeUndefined();
  });

  it('kanonik published where kullanılır (draft sızma yok — §8.1)', async () => {
    await renderPage('iznik', 'yesil-cami');
    const where = (siteFindFirst.mock.calls[0]![0] as { where: unknown }).where as Record<string, unknown>;
    expect(where['published']).toBe(true);
    expect(where['deletedAt']).toBeNull();
    expect(where['slug']).toBe('yesil-cami');
    expect(where['city']).toEqual({ published: true });
  });
});

describe('/{city}/eser/{slug} — negatif güvenlik (spec §13.2, §13.6, §21.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.iznik.example');
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('draft/unpublished eser → 404 (URL tahminiyle erişilemez)', async () => {
    siteFindFirst.mockResolvedValue(null as never);
    await expectNotFound(SiteDetailPage(pageProps('iznik', 'taslak-eser')));
  });

  it('unpublished şehir → 404 (üst şehir kontrolü)', async () => {
    cityFindFirst.mockResolvedValue(null as never);
    await expectNotFound(SiteDetailPage(pageProps('iznik', 'yesil-cami')));
    expect(siteFindFirst).not.toHaveBeenCalled();
  });

  it('geçersiz slug formatı → DB çağrısı OLMADAN 404', async () => {
    await expectNotFound(SiteDetailPage(pageProps('iznik', 'Bad_Slug')));
    await expectNotFound(SiteDetailPage(pageProps('iznik', '../admin')));
    expect(siteFindFirst).not.toHaveBeenCalled();
  });

  it('XSS: translation alanındaki <img onerror> renderda encode edilir (§21.4)', async () => {
    siteFindFirst.mockResolvedValue({
      ...PUBLISHED_SITE,
      name: { tr: 'Cami <img onerror="alert(1)" src=x>' },
      shortDescription: { tr: '<script>alert("xss")</script> açıklama' },
    } as never);
    const html = await renderPage('iznik', 'yesil-cami');
    // React default escaping: ham tag YOK, encode edilmiş metin VAR
    expect(html).not.toContain('<img onerror');
    expect(html).toContain('&lt;img onerror');
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
  });

  it('JSON-LD injection: isimde </script> varsa çıktıda ham dizge GEÇMEZ (§13.6)', async () => {
    siteFindFirst.mockResolvedValue({
      ...PUBLISHED_SITE,
      name: { tr: 'Cami </script><script>alert(1)</script>' },
    } as never);
    const html = await renderPage('iznik', 'yesil-cami');
    // Script bloğu kapanışından önce enjeksiyon dizisi yok
    expect(html).not.toContain('</script><script>');
    const jsonLd = extractJsonLd(html);
    expect(jsonLd).toContain('\\u003c');
    // Escape yalnızca dizge içindedir; JSON geri çözülebilir
    const parsed = JSON.parse(jsonLd) as { name: string };
    expect(parsed.name).toBe('Cami </script><script>alert(1)</script>');
  });

  it('JSON-LD kontrol karakterli isim temizlenir', async () => {
    siteFindFirst.mockResolvedValue({
      ...PUBLISHED_SITE,
      name: { tr: 'A\u0000B\u0007C' },
    } as never);
    const html = await renderPage('iznik', 'yesil-cami');
    const parsed = JSON.parse(extractJsonLd(html)) as { name: string };
    expect(parsed.name).toBe('A B C');
  });
});
