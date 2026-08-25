import type { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/api-security/safeError';
import {
  validateBbox,
  validateCitySlug,
  validateLangParam,
  validatePagination,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { publishedSitesWhere } from '@/lib/db/published';
import { prisma } from '@/lib/db/prisma';
import { resolveTranslation } from '@/lib/i18n/translations';
import { DEFAULT_LANGUAGE } from '@/lib/i18n/languages';
import type { LanguageCode } from '@/lib/providers/types';
import { isAllowedCdnUrl } from '@/lib/seo/cdn-assets';

/**
 * GET /api/cities/{citySlug}/sites (spec §8.3) — eser listesi.
 *
 * Güvenlik: published (site + şehir, kanonik publishedSitesWhere);
 * pagination (pageSize ≤ 100 clamp); opsiyonel bbox validation;
 * yalnızca public alanlar (internal id DÖNMEZ).
 */

export const GET = withApiHandler<{ citySlug: string }>(
  { rateLimit: 'publicRead', methods: ['GET'] },
  async ({ params, searchParams }) => {
    const citySlug = validateCitySlug(params.citySlug);
    const lang: LanguageCode = searchParams.has('lang')
      ? validateLangParam(searchParams.get('lang'))
      : DEFAULT_LANGUAGE;
    const { page, pageSize } = validatePagination(searchParams);

    const city = await findPublishedCityBySlug(citySlug);
    if (!city) {
      throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    }

    // Opsiyonel bbox filtresi (§8.5 bbox format doğrulaması).
    let bboxExtra: Prisma.SiteWhereInput | undefined;
    if (searchParams.has('bbox')) {
      const bbox = validateBbox(searchParams.get('bbox'));
      bboxExtra = {
        lat: { gte: bbox.south, lte: bbox.north },
        lng: { gte: bbox.west, lte: bbox.east },
      };
    }

    const where = publishedSitesWhere(city.id, bboxExtra);

    const [sites, total] = await Promise.all([
      prisma.site.findMany({
        where,
        select: {
          slug: true,
          name: true,
          category: true,
          periods: true,
          shortDescription: true,
          lat: true,
          lng: true,
          featured: true,
          coverImage: true,
        },
        orderBy: [{ featured: 'desc' }, { slug: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.site.count({ where }),
    ]);

    return Response.json({
      sites: sites.map((site) => ({
        slug: site.slug,
        name: resolveTranslation(site.name, lang),
        category: site.category,
        periods: site.periods,
        ...(site.shortDescription
          ? { shortDescription: resolveTranslation(site.shortDescription, lang) }
          : {}),
        lat: site.lat,
        lng: site.lng,
        featured: site.featured,
         ...(isAllowedCdnUrl(site.coverImage) ? { coverImage: site.coverImage } : {}),
      })),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  },
);
