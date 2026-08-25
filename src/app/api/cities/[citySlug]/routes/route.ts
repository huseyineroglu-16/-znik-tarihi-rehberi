import { ApiError } from '@/lib/api-security/safeError';
import { validateCitySlug, validateLangParam } from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { publishedRoutesWhere } from '@/lib/db/published';
import { prisma } from '@/lib/db/prisma';
import { resolveTranslation } from '@/lib/i18n/translations';
import { DEFAULT_LANGUAGE } from '@/lib/i18n/languages';
import type { LanguageCode } from '@/lib/providers/types';

/**
 * GET /api/cities/{citySlug}/routes (spec §8.3) — rota listesi.
 *
 * Güvenlik: published (rota + şehir); yalnızca public alanlar.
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

    const routes = await prisma.routeTemplate.findMany({
      where: publishedRoutesWhere(city.id),
      select: {
        slug: true,
        name: true,
        description: true,
        theme: true,
        transport: true,
        durationMin: true,
        difficulty: true,
        accessible: true,
        featured: true,
      },
      orderBy: [{ featured: 'desc' }, { slug: 'asc' }],
    });

    return Response.json({
      routes: routes.map((route) => ({
        slug: route.slug,
        name: resolveTranslation(route.name, lang),
        ...(route.description
          ? { description: resolveTranslation(route.description, lang) }
          : {}),
        ...(route.theme ? { theme: route.theme } : {}),
        transport: route.transport,
        ...(route.durationMin != null ? { durationMin: route.durationMin } : {}),
        ...(route.difficulty ? { difficulty: route.difficulty } : {}),
        accessible: route.accessible,
        featured: route.featured,
      })),
    });
  },
);
