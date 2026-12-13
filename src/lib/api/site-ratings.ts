import { prisma } from '@/lib/db/prisma';
import { publishedSitesWhere } from '@/lib/db/published';

export interface SiteRatingStats {
  average: number | null;
  count: number;
  userScore: number | null;
}

/**
 * Get rating stats for a published site.
 * Only published sites return stats — unpublished sites get null (fail-closed).
 */
export async function getSiteRatingStats(
  siteId: string,
  anonymousId?: string,
): Promise<SiteRatingStats | null> {
  // Verify site and parent city are published (canonical fail-closed guard)
  const site = await prisma.site.findFirst({
    where: publishedSitesWhere(undefined, { id: siteId }),
    select: { id: true },
  });
  if (!site) return null;

  const [aggregate, userRating] = await Promise.all([
    prisma.siteRating.aggregate({
      where: { siteId },
      _avg: { score: true },
      _count: true,
    }),
    anonymousId
      ? prisma.siteRating.findUnique({
          where: { siteId_anonymousId: { siteId, anonymousId } },
          select: { score: true },
        })
      : null,
  ]);

  const average =
    aggregate._avg.score !== null
      ? Math.round(aggregate._avg.score * 10) / 10
      : null;

  return {
    average,
    count: aggregate._count,
    userScore: userRating?.score ?? null,
  };
}

/**
 * Batch get rating stats for multiple site IDs (route builder use case).
 * Sadece aggregate (ortalama+sayı) döndürür — güvenlik açısından düşük riskli.
 * Çağıran (listPublishedSites) zaten yalnızca published site ID'leri iletir;
 * burada ayrı bir published kontrolü YAPILMAZ, çünkü:
 *  - groupBy yalnızca mevcut site_rating satırlarını döndürür
 *  - Dönen veri sadece ortalama/sayıdır (hassas veri değil)
 *  - Defense-in-depth çağıran katmanında sağlanır
 */
export async function getSiteRatingStatsBatch(
  siteIds: string[],
): Promise<Map<string, { average: number | null; count: number }>> {
  if (siteIds.length === 0) return new Map();

  const rows = await prisma.siteRating.groupBy({
    by: ['siteId'],
    where: { siteId: { in: siteIds } },
    _avg: { score: true },
    _count: true,
  });

  const map = new Map<string, { average: number | null; count: number }>();
  for (const row of rows) {
    map.set(row.siteId, {
      average:
        row._avg.score !== null
          ? Math.round(row._avg.score * 10) / 10
          : null,
      count: row._count,
    });
  }
  return map;
}