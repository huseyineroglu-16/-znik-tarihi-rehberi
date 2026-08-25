import { ApiError } from '@/lib/api-security/safeError';
import {
  validateCitySlug,
  validateContentSlug,
  validateLangParam,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { publishedPlacesWhere } from '@/lib/db/published';
import { prisma } from '@/lib/db/prisma';
import { resolveTranslation } from '@/lib/i18n/translations';
import { DEFAULT_LANGUAGE } from '@/lib/i18n/languages';
import type { LanguageCode } from '@/lib/providers/types';
import { filterAllowedCdnUrls } from '@/lib/seo/cdn-assets';

/**
 * GET /api/cities/{citySlug}/places/{placeSlug} (spec §8.3) — mekan detayı.
 *
 * Güvenlik: published (mekan + şehir); slug validation; internal id ve
 * moderation alanları DÖNMEZ. website/menuUrl/instagram alanları DB'ye
 * yazılırken scheme-whitelist'ten geçer (§7.8, admin fazı); burada olduğu
 * gibi döner.
 */

export const GET = withApiHandler<{ citySlug: string; placeSlug: string }>(
  { rateLimit: 'publicRead', methods: ['GET'] },
  async ({ params, searchParams }) => {
    const citySlug = validateCitySlug(params.citySlug);
    const placeSlug = validateContentSlug(params.placeSlug, 'placeSlug');
    const lang: LanguageCode = searchParams.has('lang')
      ? validateLangParam(searchParams.get('lang'))
      : DEFAULT_LANGUAGE;

    const city = await findPublishedCityBySlug(citySlug);
    if (!city) {
      throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    }

    const place = await prisma.place.findFirst({
      where: publishedPlacesWhere(city.id, { slug: placeSlug }),
      select: {
        slug: true,
        name: true,
        category: true,
        tags: true,
        description: true,
        lat: true,
        lng: true,
        address: true,
        phone: true,
        website: true,
        menuUrl: true,
        instagram: true,
        priceLevel: true,
        openingHours: true,
        images: true,
        accessibility: true,
        familyFriendly: true,
        outdoor: true,
        indoor: true,
        toilet: true,
        parking: true,
      },
    });

    if (!place) {
      throw new ApiError('NOT_FOUND', 'Mekan bulunamadı.');
    }

    return Response.json({
      place: {
        slug: place.slug,
        name: resolveTranslation(place.name, lang),
        category: place.category,
        tags: place.tags,
        ...(place.description
          ? { description: resolveTranslation(place.description, lang) }
          : {}),
        lat: place.lat,
        lng: place.lng,
        ...(place.address ? { address: place.address } : {}),
        ...(place.phone ? { phone: place.phone } : {}),
        ...(place.website ? { website: place.website } : {}),
        ...(place.menuUrl ? { menuUrl: place.menuUrl } : {}),
        ...(place.instagram ? { instagram: place.instagram } : {}),
        ...(place.priceLevel ? { priceLevel: place.priceLevel } : {}),
        ...(place.openingHours ? { openingHours: place.openingHours } : {}),
         images: filterAllowedCdnUrls(place.images),
        ...(place.accessibility ? { accessibility: place.accessibility } : {}),
        familyFriendly: place.familyFriendly,
        outdoor: place.outdoor,
        indoor: place.indoor,
        toilet: place.toilet,
        parking: place.parking,
      },
    });
  },
);
