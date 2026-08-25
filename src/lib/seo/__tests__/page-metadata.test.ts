import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildPageMetadata,
  languageUrl,
  META_DESCRIPTION_MAX_LENGTH,
  META_TITLE_MAX_LENGTH,
  sanitizeMetaText,
} from '../page-metadata';

/**
 * spec §13.3 (canonical/hreflang/x-default), §13.7 (meta length limit,
 * og:image yalnız CDN, og:url trusted canonical) — kabul kriterleri 3.
 */
describe('sanitizeMetaText (spec §13.7)', () => {
  it('kontrol karakterleri temizlenir, boşluklar normalize edilir', () => {
    expect(sanitizeMetaText('a\u0000b\u0007c\nd  \te', 100)).toBe('a b c d e');
  });

  it('uzunluk sınırı uygulanır (title 70, description 170)', () => {
    const long = 'x'.repeat(500);
    const title = sanitizeMetaText(long, META_TITLE_MAX_LENGTH);
    const description = sanitizeMetaText(long, META_DESCRIPTION_MAX_LENGTH);
    expect(title.length).toBeLessThanOrEqual(META_TITLE_MAX_LENGTH);
    expect(description.length).toBeLessThanOrEqual(META_DESCRIPTION_MAX_LENGTH);
    expect(title.endsWith('…')).toBe(true);
  });

  it('string olmayan değer → boş string', () => {
    expect(sanitizeMetaText(undefined, 10)).toBe('');
    expect(sanitizeMetaText(42, 10)).toBe('');
  });
});

describe('languageUrl', () => {
  it('varsayılan dil → çıplak path; diğer dil → ?lang=', () => {
    expect(languageUrl('/iznik/eser/x', 'tr', 'tr')).toBe('/iznik/eser/x');
    expect(languageUrl('/iznik/eser/x', 'en', 'tr')).toBe('/iznik/eser/x?lang=en');
  });
});

describe('buildPageMetadata (spec §13.3, §13.7)', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.iznik.example');
  });
  afterEach(() => vi.unstubAllEnvs());

  const base = {
    path: '/iznik/eser/yesil-cami',
    lang: 'tr' as const,
    defaultLang: 'tr' as const,
    supportedLangs: ['tr', 'en'],
    title: 'Yeşil Cami',
    description: 'İznik simgesel camisi.',
  };

  it('canonical mutlak ve trusted originden; hreflang tr/en + x-default mevcut', () => {
    const metadata = buildPageMetadata(base);
    expect(metadata.alternates?.canonical).toBe(
      'https://iznik.example/iznik/eser/yesil-cami',
    );
    const languages = metadata.alternates?.languages as Record<string, string>;
    expect(languages['tr']).toBe('https://iznik.example/iznik/eser/yesil-cami');
    expect(languages['en']).toBe(
      'https://iznik.example/iznik/eser/yesil-cami?lang=en',
    );
    expect(languages['x-default']).toBe(
      'https://iznik.example/iznik/eser/yesil-cami',
    );
    expect(metadata.openGraph?.url).toBe(
      'https://iznik.example/iznik/eser/yesil-cami',
    );
  });

  it('en varyantında canonical ?lang=en taşır (kendine işaret)', () => {
    const metadata = buildPageMetadata({ ...base, lang: 'en' });
    expect(metadata.alternates?.canonical).toBe(
      'https://iznik.example/iznik/eser/yesil-cami?lang=en',
    );
  });

  it('hreflang yalnız şehrin desteklediği dillerle sınırlı (§13.3)', () => {
    const metadata = buildPageMetadata({ ...base, supportedLangs: ['tr'] });
    const languages = metadata.alternates?.languages as Record<string, string>;
    expect(languages['tr']).toBeDefined();
    expect(languages['en']).toBeUndefined();
    expect(languages['x-default']).toBeDefined();
  });

  it('og:image yalnız CDN allowlistten geçerse yayınlanır (§13.7)', () => {
    const withCdn = buildPageMetadata({
      ...base,
      ogImage: 'https://cdn.iznik.example/img/yesil-cami.jpg',
    });
    expect(withCdn.openGraph?.images).toEqual([
      { url: 'https://cdn.iznik.example/img/yesil-cami.jpg' },
    ]);

    const withEvil = buildPageMetadata({
      ...base,
      ogImage: 'https://evil.example/steal.jpg',
    });
    expect(withEvil.openGraph?.images).toBeUndefined();

    const withJs = buildPageMetadata({
      ...base,
      ogImage: 'javascript:alert(1)',
    });
    expect(withJs.openGraph?.images).toBeUndefined();
  });

  it('env tanımsızsa canonical/og:url user-controlled ÜRETİLMEZ (fail-closed)', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    const metadata = buildPageMetadata(base);
    // Origin yokken canonical relative kalır (mutlak user-controlled URL yok)
    expect(metadata.alternates?.canonical).toBe('/iznik/eser/yesil-cami');
    expect(metadata.openGraph?.url).toBe('/iznik/eser/yesil-cami');
  });

  it('title/description sanitize + length limit uygulanır', () => {
    const metadata = buildPageMetadata({
      ...base,
      title: `A\u0000B${'x'.repeat(200)}`,
      description: `D\u0001E${'y'.repeat(400)}`,
    });
    const title = metadata.title as string;
    const description = metadata.description as string;
    expect(title).not.toContain('\u0000');
    expect(title.length).toBeLessThanOrEqual(META_TITLE_MAX_LENGTH);
    expect(description.length).toBeLessThanOrEqual(META_DESCRIPTION_MAX_LENGTH);
  });
});
