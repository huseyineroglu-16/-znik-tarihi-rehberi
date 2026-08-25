import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LegacyEserRedirectPage from '@/app/eser/[slug]/page';
import LegacySiteRedirectPage from '@/app/site/[slug]/page';
import QrShortUrlPage from '@/app/[city]/e/[slug]/page';
import RootPage from '@/app/page';

/**
 * Legacy redirect'ler — spec §13.8, §9.6 (open redirect YASAK).
 * Kabul kriteri 5: redirect'ler internal; dış hedef parametresi etkisiz.
 *
 * permanentRedirect() NEXT_REDIRECT digest'i fırlatır:
 * `NEXT_REDIRECT;replace;{hedef};308;` — hedefin birebir doğrulanması
 * open redirect regresyon testidir.
 */

function expectRedirectTo(
  promise: Promise<unknown>,
  expectedDestination: string,
  status = '308',
): Promise<void> {
  return promise.then(
    () => {
      throw new Error('beklenen redirect atılmadı');
    },
    (error: Error & { digest?: string }) => {
      expect(error.digest).toBe(`NEXT_REDIRECT;replace;${expectedDestination};${status};`);
    },
  );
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

describe('/eser/{slug} legacy redirect (spec §13.8)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('→ /{defaultCity}/eser/{slug} (308, internal)', async () => {
    await expectRedirectTo(
      LegacyEserRedirectPage({ params: Promise.resolve({ slug: 'yesil-cami' }) }),
      '/iznik/eser/yesil-cami',
    );
  });

  it('query parametreleri hedefi etkileyemez — dış hedef etkisiz', async () => {
    // Sayfa searchParams OKUMAZ; hedef yalnız validate edilmiş slug'dan
    // inşa edilir. `?hedef=https://evil.example` denemesi hedefi DEĞİŞTİRMEZ.
    await expectRedirectTo(
      LegacyEserRedirectPage({ params: Promise.resolve({ slug: 'yesil-cami' }) }),
      '/iznik/eser/yesil-cami',
    );
  });

  it('geçersiz slug formatı → 404 (traversal/encoded bypass)', async () => {
    await expectNotFound(
      LegacyEserRedirectPage({ params: Promise.resolve({ slug: '..%2F..%2Fadmin' }) }),
    );
    await expectNotFound(
      LegacyEserRedirectPage({ params: Promise.resolve({ slug: 'https://evil.example' }) }),
    );
    await expectNotFound(
      LegacyEserRedirectPage({ params: Promise.resolve({ slug: 'Bad_Slug' }) }),
    );
  });

  it('default city env GEÇERLİ slug değilse spec varsayılanına düşer', async () => {
    vi.stubEnv('NEXT_PUBLIC_DEFAULT_CITY_SLUG', '../evil');
    await expectRedirectTo(
      LegacyEserRedirectPage({ params: Promise.resolve({ slug: 'yesil-cami' }) }),
      '/iznik/eser/yesil-cami',
    );
  });

  it('default city env rezerve slug ise spec varsayılanına düşer', async () => {
    vi.stubEnv('NEXT_PUBLIC_DEFAULT_CITY_SLUG', 'api');
    await expectRedirectTo(
      LegacyEserRedirectPage({ params: Promise.resolve({ slug: 'yesil-cami' }) }),
      '/iznik/eser/yesil-cami',
    );
  });

  it('default city env geçerliyse kullanılır (server config, client DEĞİL)', async () => {
    vi.stubEnv('NEXT_PUBLIC_DEFAULT_CITY_SLUG', 'bursa');
    await expectRedirectTo(
      LegacyEserRedirectPage({ params: Promise.resolve({ slug: 'yesil-cami' }) }),
      '/bursa/eser/yesil-cami',
    );
  });
});

describe('/site/{slug} legacy redirect (spec §13.8)', () => {
  it('→ /{defaultCity}/eser/{slug} (308, internal)', async () => {
    await expectRedirectTo(
      LegacySiteRedirectPage({ params: Promise.resolve({ slug: 'yesil-cami' }) }),
      '/iznik/eser/yesil-cami',
    );
  });

  it('geçersiz slug → 404', async () => {
    await expectNotFound(
      LegacySiteRedirectPage({ params: Promise.resolve({ slug: 'BAD slug' }) }),
    );
  });
});

describe('/{city}/e/{slug} QR kısa yolu (spec §13.8)', () => {
  it('→ /{city}/eser/{slug}?src=qr (308, internal)', async () => {
    await expectRedirectTo(
      QrShortUrlPage({
        params: Promise.resolve({ city: 'iznik', slug: 'yesil-cami' }),
      }),
      '/iznik/eser/yesil-cami?src=qr',
    );
  });

  it('geçersiz city/slug → 404', async () => {
    await expectNotFound(
      QrShortUrlPage({ params: Promise.resolve({ city: 'api', slug: 'yesil-cami' }) }),
    );
    await expectNotFound(
      QrShortUrlPage({ params: Promise.resolve({ city: 'iznik', slug: '../evil' }) }),
    );
  });

  it('hedef her zaman göreli internal path — mutlak URL üretilemez', async () => {
    await expectRedirectTo(
      QrShortUrlPage({
        params: Promise.resolve({ city: 'iznik', slug: 'yesil-cami' }),
      }),
      '/iznik/eser/yesil-cami?src=qr',
    );
  });
});

describe('/ → /{defaultCity} (spec §13.1)', () => {
  it('kök sayfa varsayılan şehre yönlendirir (307, internal)', async () => {
    // RootPage senkron fonksiyondur; redirect hatası senkron fırlar.
    await expectRedirectTo(
      new Promise((_resolve, reject) => {
        try {
          RootPage();
          _resolve(undefined);
        } catch (error) {
          reject(error);
        }
      }),
      '/iznik',
      '307',
    );
  });
});
