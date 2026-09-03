import { ApiError } from '@/lib/api-security/safeError';
import {
  validateCitySlug,
  validateContentSlug,
  validateRatingScore,
  validateUuid,
  rejectUnknownFields,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { getSiteRatingStats } from '@/lib/api/site-ratings';
import { publishedSitesWhere } from '@/lib/db/published';
import { prisma } from '@/lib/db/prisma';

/**
 * GET|POST /api/cities/{citySlug}/sites/{siteSlug}/ratings
 *
 * GET:  Return rating stats (average, count, userScore) for a published site.
 * POST: Upsert a star rating (1-5) from an anonymous user.
 *
 * Security: published-only (404 for unpublished sites); server-side validation;
 * rate-limited per IP+anonymousId; no audit logging (low-privilege public action).
 */

export const GET = withApiHandler<{ citySlug: string; siteSlug: string }>(
  { rateLimit: 'publicRead', methods: ['GET'] },
  async ({ params, searchParams }) => {
    const citySlug = validateCitySlug(params.citySlug);
    const siteSlug = validateContentSlug(params.siteSlug, 'siteSlug');

    const city = await findPublishedCityBySlug(citySlug);
    if (!city) {
      throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    }

    const anonymousId = searchParams.has('anonymousId')
      ? validateUuid(searchParams.get('anonymousId'), 'anonymousId')
      : undefined;

    const site = await prisma.site.findFirst({
      where: publishedSitesWhere(city.id, { slug: siteSlug }),
      select: { id: true },
    });
    if (!site) {
      throw new ApiError('NOT_FOUND', 'Eser bulunamadı.');
    }

    const stats = await getSiteRatingStats(site.id, anonymousId);

    return Response.json({
      average: stats?.average ?? null,
      count: stats?.count ?? 0,
      userScore: stats?.userScore ?? null,
    });
  },
);

export const POST = withApiHandler<{ citySlug: string; siteSlug: string }>(
  { rateLimit: 'publicVote', methods: ['POST'] },
  async ({ params, body }) => {
    const citySlug = validateCitySlug(params.citySlug);
    const siteSlug = validateContentSlug(params.siteSlug, 'siteSlug');

    if (!body) {
      throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    }

    // Reject unknown fields (mass-assignment protection)
    rejectUnknownFields(body, ['anonymousId', 'score']);

    const anonymousId = validateUuid(body.anonymousId, 'anonymousId');
    const score = validateRatingScore(body.score);

    const city = await findPublishedCityBySlug(citySlug);
    if (!city) {
      throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    }

    const site = await prisma.site.findFirst({
      where: publishedSitesWhere(city.id, { slug: siteSlug }),
      select: { id: true },
    });
    if (!site) {
      throw new ApiError('NOT_FOUND', 'Eser bulunamadı.');
    }

    // Upsert the rating
    await prisma.siteRating.upsert({
      where: { siteId_anonymousId: { siteId: site.id, anonymousId } },
      create: { siteId: site.id, anonymousId, score },
      update: { score },
    });

    // Re-fetch the aggregated stats
    const stats = await getSiteRatingStats(site.id, anonymousId);

    return Response.json({
      average: stats?.average ?? null,
      count: stats?.count ?? 0,
      userScore: stats?.userScore ?? null,
    });
  },
);