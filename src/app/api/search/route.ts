import { ApiError } from '@/lib/api-security/safeError';
import {
  validateBoundedString,
  validateCitySlug,
  validateLangParam,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { publishedPlacesWhere, publishedSitesWhere } from '@/lib/db/published';
import { prisma } from '@/lib/db/prisma';
import { resolveTranslation } from '@/lib/i18n/translations';
import { DEFAULT_LANGUAGE } from '@/lib/i18n/languages';
import type { LanguageCode } from '@/lib/providers/types';

/**
 * GET /api/search (spec §8.3) — published içerikte arama.
 *
 * Güvenlik:
 *  - query uzunluk limiti ≤ 100 (§8.3); kontrol karakterleri reddedilir.
 *  - Injection: eşleştirme uygulama tarafında (Prisma parametreli sorgu +
 *    JS contains) — SQL/NoSQL injection yüzeyi yok.
 *  - SIKI rate limit ('search' kuralı — §8.5).
 *  - Yalnızca published içerik (kanonik published*Where) aranır.
 *  - Sonuç sayısı sınırlı (≤ 20/kategori).
 */

/** Türkçe İ/I/ı/i uyumlu arama normalizasyonu (birleşen nokta U+0307 temizlenir). */
function normalizeSearchText(text: string): string {
  return text.toLocaleLowerCase('tr-TR').replace(/\u0307/g, '');
}

const QUERY_MAX_LENGTH = 100;
const MAX_RESULTS_PER_TYPE = 20;

/** Kontrol karakteri taşıyan sorgu reddedilir (log/injection hijyeni). */
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

export const GET = withApiHandler(
  { rateLimit: 'search', methods: ['GET'] },
  async ({ searchParams }) => {
    const q = validateBoundedString(searchParams.get('q'), 'q', {
      min: 1,
      max: QUERY_MAX_LENGTH,
    });
    if (CONTROL_CHAR_PATTERN.test(q)) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz arama sorgusu.', {
        details: { fields: [{ field: 'q', reason: 'izin verilmeyen karakter' }] },
      });
    }

    const lang: LanguageCode = searchParams.has('lang')
      ? validateLangParam(searchParams.get('lang'))
      : DEFAULT_LANGUAGE;

    // Opsiyonel şehir kısıtı (validate + published kontrolü).
    let cityId: string | undefined;
    if (searchParams.has('citySlug')) {
      const citySlug = validateCitySlug(searchParams.get('citySlug'));
      const city = await findPublishedCityBySlug(citySlug);
      if (!city) {
        throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
      }
      cityId = city.id;
    }

    const needle = normalizeSearchText(q);

    const [sites, places] = await Promise.all([
      prisma.site.findMany({
        where: publishedSitesWhere(cityId ?? undefined, cityId ? undefined : {}),
        select: {
          slug: true,
          name: true,
          category: true,
          shortDescription: true,
          lat: true,
          lng: true,
        },
        take: 500,
      }),
      prisma.place.findMany({
        where: publishedPlacesWhere(cityId ?? undefined, cityId ? undefined : {}),
        select: {
          slug: true,
          name: true,
          category: true,
          description: true,
          lat: true,
          lng: true,
        },
        take: 500,
      }),
    ]);

    const matchesSite = (s: (typeof sites)[number]) =>
      normalizeSearchText(s.slug).includes(needle) ||
      normalizeSearchText(resolveTranslation(s.name, lang)).includes(needle) ||
      (s.shortDescription
        ? normalizeSearchText(resolveTranslation(s.shortDescription, lang)).includes(needle)
        : false);

    const matchesPlace = (p: (typeof places)[number]) =>
      normalizeSearchText(p.slug).includes(needle) ||
      normalizeSearchText(resolveTranslation(p.name, lang)).includes(needle) ||
      (p.description
        ? normalizeSearchText(resolveTranslation(p.description, lang)).includes(needle)
        : false);

    return Response.json({
      query: q,
      results: {
        sites: sites
          .filter(matchesSite)
          .slice(0, MAX_RESULTS_PER_TYPE)
          .map((s) => ({
            slug: s.slug,
            name: resolveTranslation(s.name, lang),
            category: s.category,
            lat: s.lat,
            lng: s.lng,
          })),
        places: places
          .filter(matchesPlace)
          .slice(0, MAX_RESULTS_PER_TYPE)
          .map((p) => ({
            slug: p.slug,
            name: resolveTranslation(p.name, lang),
            category: p.category,
            lat: p.lat,
            lng: p.lng,
          })),
      },
    });
  },
);
