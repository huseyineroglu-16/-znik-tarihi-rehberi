import type { Metadata } from 'next';
import type { LanguageCode } from '@/lib/providers/types';
import { SUPPORTED_LANGUAGES } from '@/lib/i18n/languages';
import { isAllowedCdnUrl } from './cdn-assets';
import { canonicalOriginOrNull } from './site-url';

/**
 * Public sayfa metadata üretimi — spec §13.3 (canonical/hreflang/x-default),
 * §13.7 (meta length limit, og:url trusted canonical, og:image yalnız CDN).
 *
 * Politika: seo-multicity; public sayfa uygulaması: public-web.
 * Origin YALNIZCA canonicalOriginOrNull'dan (env) gelir — istek/Host
 * türevli canonical ÜRETİLMEZ (Y-1 fail-closed: origin yoksa canonical ve
 * mutlak alternatelar atlanır; üretimde env release-gate ile zorunludur).
 *
 * URL şeması: varsayılan dil → çıplak path; diğer diller → `?lang=xx`.
 * x-default → varsayılan dil URL'i (çıplak path).
 */

export const META_TITLE_MAX_LENGTH = 70;
export const META_DESCRIPTION_MAX_LENGTH = 170;

/**
 * Meta metin sanitizasyonu (spec §13.7): kontrol karakterleri temizlenir,
 * boşluklar normalize edilir, uzunluk sınırlanır. HTML kaçışı React/Next
 * metadata render'ının varsayılanıdır; burada içerik ve uzunluk güvenceye
 * alınır (başlık/meta enjeksiyon yüzeyi kapatılır).
 */
export function sanitizeMetaText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  const cleaned = value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

/** Dil varyant URL'i: varsayılan dil çıplak path, diğerleri ?lang=xx (veya &lang=xx). */
export function languageUrl(
  path: string,
  lang: LanguageCode,
  defaultLang: LanguageCode,
): string {
  if (lang === defaultLang) return path;
  const separator = path.includes('?') ? '&' : '?';
  return `${path}${separator}lang=${lang}`;
}

export interface PageMetadataInput {
  /** Canonical path (ör. '/iznik/eser/yesil-cami') — yalnız server-side inşa. */
  readonly path: string;
  readonly lang: LanguageCode;
  readonly defaultLang: LanguageCode;
  /** Şehrin desteklediği diller (hreflang bu kesiime sınırlı — §13.3). */
  readonly supportedLangs: readonly string[];
  readonly title: string;
  readonly description?: string;
  /** og:image adayı; yalnız CDN allowlist'ten geçerse kullanılır (§13.7). */
  readonly ogImage?: string | null;
}

export function buildPageMetadata(input: PageMetadataInput): Metadata {
  const origin = canonicalOriginOrNull();

  const canonicalPath = languageUrl(input.path, input.lang, input.defaultLang);
  const canonical = origin ? `${origin}${canonicalPath}` : canonicalPath;

  // hreflang: kanonik dil whitelist'i ∩ şehrin desteklediği diller
  const languages: Record<string, string> = {};
  for (const lang of SUPPORTED_LANGUAGES) {
    if (!input.supportedLangs.includes(lang)) continue;
    const href = languageUrl(input.path, lang, input.defaultLang);
    languages[lang] = origin ? `${origin}${href}` : href;
  }
  // x-default: varsayılan dil hedefi (§13.3)
  languages['x-default'] = origin ? `${origin}${input.path}` : input.path;

  const title = sanitizeMetaText(input.title, META_TITLE_MAX_LENGTH);
  const description = input.description
    ? sanitizeMetaText(input.description, META_DESCRIPTION_MAX_LENGTH)
    : undefined;
  const ogImage = isAllowedCdnUrl(input.ogImage) ? input.ogImage : null;

  return {
    title,
    ...(description ? { description } : {}),
    alternates: {
      canonical,
      languages,
    },
    openGraph: {
      title,
      ...(description ? { description } : {}),
      url: canonical,
      type: 'website',
      siteName: 'İznik 3D Rehber',
      ...(ogImage ? { images: [{ url: ogImage }] } : {}),
    },
  };
}
