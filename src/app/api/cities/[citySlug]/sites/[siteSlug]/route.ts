import { ApiError } from '@/lib/api-security/safeError';
import {
  validateCitySlug,
  validateContentSlug,
  validateLangParam,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { publishedSitesWhere } from '@/lib/db/published';
import { prisma } from '@/lib/db/prisma';
import { resolveTranslation } from '@/lib/i18n/translations';
import { DEFAULT_LANGUAGE } from '@/lib/i18n/languages';
import type { LanguageCode } from '@/lib/providers/types';
import { filterAllowedCdnUrls, isAllowedCdnUrl } from '@/lib/seo/cdn-assets';

/**
 * GET /api/cities/{citySlug}/sites/{siteSlug} (spec §8.3) — eser detayı.
 *
 * Güvenlik: published (site + şehir); slug validation; draft site URL
 * tahminiyle erişilemez → 404 (§21.3); internal id/createdBy/updatedBy/
 * moderation alanları DÖNMEZ.
 */

export const GET = withApiHandler<{ citySlug: string; siteSlug: string }>(
  { rateLimit: 'publicRead', methods: ['GET'] },
  async ({ params, searchParams }) => {
    const citySlug = validateCitySlug(params.citySlug);
    const siteSlug = validateContentSlug(params.siteSlug, 'siteSlug');
    const lang: LanguageCode = searchParams.has('lang')
      ? validateLangParam(searchParams.get('lang'))
      : DEFAULT_LANGUAGE;

    const city = await findPublishedCityBySlug(citySlug);
    if (!city) {
      throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    }

    const site = await prisma.site.findFirst({
      where: publishedSitesWhere(city.id, { slug: siteSlug }),
      select: {
        slug: true,
        name: true,
        alternativeNames: true,
        category: true,
        periods: true,
        shortDescription: true,
        longDescription: true,
        story: true,
        childDescription: true,
        lat: true,
        lng: true,
        address: true,
        visitDurationMin: true,
        openingHours: true,
        ticket: true,
        accessibility: true,
        restorationStatus: true,
        featured: true,
        coverImage: true,
        gallery: true,
      },
    });

    if (!site) {
      throw new ApiError('NOT_FOUND', 'Eser bulunamadı.');
    }

    return Response.json({
      site: {
        slug: site.slug,
        name: resolveTranslation(site.name, lang),
        alternativeNames: site.alternativeNames,
        category: site.category,
        periods: site.periods,
        ...(site.shortDescription
          ? { shortDescription: resolveTranslation(site.shortDescription, lang) }
          : {}),
        ...(site.longDescription
          ? { longDescription: resolveTranslation(site.longDescription, lang) }
          : {}),
        ...(site.story ? { story: resolveTranslation(site.story, lang) } : {}),
        ...(site.childDescription
          ? { childDescription: resolveTranslation(site.childDescription, lang) }
          : {}),
        lat: site.lat,
        lng: site.lng,
        ...(site.address ? { address: site.address } : {}),
        ...(site.visitDurationMin != null
          ? { visitDurationMin: site.visitDurationMin }
          : {}),
        ...(site.openingHours ? { openingHours: site.openingHours } : {}),
        ...(site.ticket ? { ticket: site.ticket } : {}),
        ...(site.accessibility ? { accessibility: site.accessibility } : {}),
        restorationStatus: site.restorationStatus,
        featured: site.featured,
         ...(isAllowedCdnUrl(site.coverImage) ? { coverImage: site.coverImage } : {}),
         gallery: filterAllowedCdnUrls(site.gallery),
      },
    });
  },
);
