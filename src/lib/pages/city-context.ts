import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import type { PublicCityRecord } from '@/lib/api/public-queries';
import { resolvePageLanguage } from '@/lib/i18n/languages';
import type { LanguageCode } from '@/lib/providers/types';
import { isValidCitySlug } from '@/lib/seo/slugs';

/**
 * Public şehir sayfası bağlam çözümleyici (public-web sahipliği).
 *
 * Tek yerde: citySlug format + rezerve slug reddi (seo/slugs kanonik),
 * published şehir DB kontrolü (public-queries kanonik) ve sayfa dili
 * çözümleme (i18n kanonik whitelist). Null → çağıran sayfa notFound().
 * Bu modül kanonik primitiflerin KOPYASI DEĞİL, sayfa katmanı kompozisyonudur.
 */

export type PageSearchParams = Record<string, string | string[] | undefined>;

export interface CityPageContext {
  city: PublicCityRecord;
  lang: LanguageCode;
  defaultLang: LanguageCode;
}

export async function resolveCityPageContext(
  cityParam: string,
  searchParams?: PageSearchParams,
): Promise<CityPageContext | null> {
  if (!isValidCitySlug(cityParam)) return null;
  const city = await findPublishedCityBySlug(cityParam);
  if (!city) return null;
  const defaultLang = resolvePageLanguage(undefined, city);
  const lang = resolvePageLanguage(searchParams?.lang, city);
  return { city, lang, defaultLang };
}
