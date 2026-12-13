import { ApiError } from '@/lib/api-security/safeError';
import { validateCitySlug, validateContentSlug } from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { publishedSitesWhere } from '@/lib/db/published';
import { prisma } from '@/lib/db/prisma';

/**
 * GET /api/ratings/batch?citySlug=iznik&slugs=ayasofyacami,romatiyatrosu
 *
 * Returns average rating and count for multiple published sites by slug.
 * Unpublished or non-existent slugs are omitted (fail-closed).
 *
 * Response: { ratings: { [slug]: { average: number|null, count: number } } }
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
    const rawSlugs = slugsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawSlugs.length === 0 || rawSlugs.length > 50) {
      throw new ApiError('VALIDATION_ERROR', '1-50 arası slug gönderilmelidir.');
    }
    const slugs = Array.from(new Set(rawSlugs.map((s) => validateContentSlug(s, 'slugs'))));

    const city = await findPublishedCityBySlug(citySlug);
    if (!city) {
      throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    }

    // Kanonik publishedSitesWhere ile yalnızca yayınlı ve silinmemiş eserler.
    const siteRows = await prisma.site.findMany({
      where: publishedSitesWhere(city.id, { slug: { in: slugs } }),
      select: { id: true, slug: true },
    });

    if (siteRows.length === 0) {
      return Response.json({ ratings: {} });
    }

    const siteIds = siteRows.map((s) => s.id);
    const rows = (await prisma.siteRating.groupBy({
      by: ['siteId'],
      where: { siteId: { in: siteIds } },
      _avg: { score: true },
      _count: true,
    })) as Array<{ siteId: string; _avg?: { score: number | null }; _count: number }>;

    // Prototip anahtarı çakışmasına kapalı map (yalnızca published site'lar döner).
    const idToSlug = new Map(siteRows.map((s) => [s.id, s.slug]));
    const ratings: Record<string, { average: number | null; count: number }> =
      Object.create(null);
    for (const row of rows) {
      const slug = idToSlug.get(row.siteId);
      if (slug) {
        ratings[slug] = {
          average: row._avg?.score != null ? Math.round(row._avg.score * 10) / 10 : null,
          count: row._count,
        };
      }
    }
    // Puanı olmayan YAYINLI eserler için varsayılan (yayınlanmamış slug'lar sızdırılmaz).
    for (const site of siteRows) {
      if (!Object.prototype.hasOwnProperty.call(ratings, site.slug)) {
        ratings[site.slug] = { average: null, count: 0 };
      }
    }

    return Response.json({ ratings });
  },
);
