import { ApiError } from '@/lib/api-security/safeError';
import { validateCitySlug, validateLangParam } from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { resolveTranslation } from '@/lib/i18n/translations';
import { DEFAULT_LANGUAGE, isLanguageCode } from '@/lib/i18n/languages';
import type { LanguageCode } from '@/lib/providers/types';
import { isAllowedCdnUrl } from '@/lib/seo/cdn-assets';

/**
 * GET /api/cities/{citySlug} (spec §8.3) — şehir detayı.
 *
 * Güvenlik: published kontrolü (unpublished → 404); slug validation;
 * response yalnızca public alanlar (internal id DÖNMEZ).
 */

export const GET = withApiHandler<{ citySlug: string }>(
  { rateLimit: 'publicRead', methods: ['GET'] },
  async ({ params, searchParams }) => {
    const citySlug = validateCitySlug(params.citySlug);
    const lang: LanguageCode = searchParams.has('lang')
      ? validateLangParam(searchParams.get('lang'))
      : DEFAULT_LANGUAGE;

    const city = await findPublishedCityBySlug(citySlug);
    if (!city) {
      throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    }

    // Şehrin supportedLangs whitelist'i kanonik dil setiyle kesişir;
    // istenen dil şehir tarafından desteklenmiyorsa default dili kullan
    // (güvenli fallback — içerik sözleşmesi).
    const effectiveLang: LanguageCode = city.supportedLangs.includes(lang)
      ? lang
      : isLanguageCode(city.defaultLang)
        ? city.defaultLang
        : DEFAULT_LANGUAGE;

    return Response.json({
      city: {
        slug: city.slug,
        name: resolveTranslation(city.name, effectiveLang),
        country: city.country,
        centerLat: city.centerLat,
        centerLng: city.centerLng,
        defaultZoom: city.defaultZoom,
        boundingBox: city.boundingBox,
        defaultLang: city.defaultLang,
        supportedLangs: city.supportedLangs,
         ...(isAllowedCdnUrl(city.coverImage) ? { coverImage: city.coverImage } : {}),
        ...(city.themeColor ? { themeColor: city.themeColor } : {}),
      },
    });
  },
);
