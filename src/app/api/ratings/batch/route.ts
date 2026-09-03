import { ApiError } from '@/lib/api-security/safeError';
import { validateCitySlug } from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { prisma } from '@/lib/db/prisma';

/**
 * GET /api/ratings/batch?citySlug=iznik&slugs=ayasofyacami,romatiyatrosu
 *
 * Returns average rating and count for multiple sites by slug.
 * Only published sites return data (fail-closed for unpublished).
 *
 * Response: { [slug]: { average: number|null, count: number } }
 */
export const GET = withApiHandler(
  { rateLimit: 'publicRead', methods: ['GET'] },
  async ({ searchParams }) => {
    const citySlugRaw = searchParams.get('citySlug');
    if (!citySlugRaw) {
      throw new ApiError('VALIDATION_ERROR', 'citySlug parametresi gerekli.');
    }
    const citySlug = validateCitySlug(citySlugRaw);

    const slugsRaw = searchParams.get('slugs');
    if (!slugsRaw) {
      throw new ApiError('VALIDATION_ERROR', 'slugs parametresi gerekli.');
    }
    const slugs = slugsRaw.split(',').filter(Boolean);
    if (slugs.length === 0 || slugs.length > 50) {
      throw new ApiError('VALIDATION_ERROR', '1-50 arası slug gönderilmelidir.');
    }

    const city = await findPublishedCityBySlug(citySlug);
    if (!city) {
      throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    }

    // Published site ID'lerini slug'dan bul
    const siteRows = await prisma.site.findMany({
      where: { cityId: city.id, published: true, deletedAt: null, slug: { in: slugs } },
      select: { id: true, slug: true },
    });

    if (siteRows.length === 0) {
      return Response.json({ ratings: {} });
    }

    const siteIds = siteRows.map((s) => s.id);
    const rows = await prisma.siteRating.groupBy({
      by: ['siteId'],
      where: { siteId: { in: siteIds } },
      _avg: { score: true },
      _count: true,
    }) as any;

    // Slug'a göre indexle
    const idToSlug = new Map(siteRows.map((s) => [s.id, s.slug]));
    const ratings: Record<string, { average: number | null; count: number }> = {};
    for (const row of rows) {
      const slug = idToSlug.get(row.siteId);
      if (slug) {
        ratings[slug] = {
          average: row._avg?.score != null ? Math.round(row._avg.score * 10) / 10 : null,
          count: row._count,
        };
      }
    }
    // Puanı olmayan eserler için varsayılan
    for (const slug of slugs) {
      if (!(slug in ratings)) {
        ratings[slug] = { average: null, count: 0 };
      }
    }

    return Response.json({ ratings });
  },
);