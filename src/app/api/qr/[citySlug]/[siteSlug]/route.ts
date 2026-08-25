import { NextResponse } from 'next/server';
import { ApiError } from '@/lib/api-security/safeError';
import { validateCitySlug, validateContentSlug } from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { publishedSitesWhere } from '@/lib/db/published';
import { prisma } from '@/lib/db/prisma';
import { trustedSiteOrigin } from '@/lib/seo/site-url';

/**
 * GET /api/qr/{citySlug}/{siteSlug} (spec §8.3, §13.8) — QR redirect.
 *
 * Güvenlik:
 *  - Hedef URL YALNIZCA internal canonical eser sayfasıdır:
 *    `/{citySlug}/eser/{siteSlug}?src=qr` — validate edilmiş slug'lardan
 *    sunucu tarafında inşa edilir; dışarıdan gelen HİÇBİR query parametresi
 *    hedefi etkileyemez (§13.8) → open redirect YOK.
 *  - Slug validation (path traversal/encoded bypass reddi — seo/slugs).
 *  - Published kontrolü: site veya şehir unpublished/draft ise 404 —
 *    URL tahminiyle draft erişimi YOK (§21.3).
 *  - Abuse rate limit ('qrRedirect' kuralı — §8.5).
 */

export const GET = withApiHandler<{ citySlug: string; siteSlug: string }>(
  { rateLimit: 'qrRedirect', methods: ['GET'] },
  async ({ request, params }) => {
    const citySlug = validateCitySlug(params.citySlug);
    const siteSlug = validateContentSlug(params.siteSlug, 'siteSlug');

    const city = await findPublishedCityBySlug(citySlug);
    if (!city) {
      throw new ApiError('NOT_FOUND', 'İçerik bulunamadı.');
    }

    const site = await prisma.site.findFirst({
      where: publishedSitesWhere(city.id, { slug: siteSlug }),
      select: { slug: true },
    });
    if (!site) {
      throw new ApiError('NOT_FOUND', 'İçerik bulunamadı.');
    }

    // Canonical internal hedef — yalnızca validate edilmiş slug'lardan.
    // Gelen isteğin query parametreleri TAMAMEN yok sayılır (§13.8).
    // Base origin NEXT_PUBLIC_SITE_URL'den (trusted) türetilir; Host header'a
    // güvenilmez (L-2 — Host header injection ile open redirect YOK).
    const target = new URL(
      `/${encodeURIComponent(citySlug)}/eser/${encodeURIComponent(siteSlug)}?src=qr`,
      trustedSiteOrigin(new URL(request.url).origin),
    );

    const response = NextResponse.redirect(target, 302);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  },
);
