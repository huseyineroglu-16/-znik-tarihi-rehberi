import { ApiError } from '@/lib/api-security/safeError';
import {
  validateCitySlug,
  validateLangParam,
  validateRouteSlug,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { publishedRoutesWhere } from '@/lib/db/published';
import { prisma } from '@/lib/db/prisma';
import { resolveTranslation } from '@/lib/i18n/translations';
import { DEFAULT_LANGUAGE } from '@/lib/i18n/languages';
import type { LanguageCode } from '@/lib/providers/types';

/**
 * GET /api/cities/{citySlug}/routes/{routeSlug} (spec §8.3) — rota detayı.
 *
 * Güvenlik: published (rota + şehir); slug validation (rezerve slug'lar
 * reddedilir — seo/slugs kanonik); duraklarda yalnızca public slug
 * referansları döner (internal id DÖNMEZ).
 */

export const GET = withApiHandler<{ citySlug: string; routeSlug: string }>(
  { rateLimit: 'publicRead', methods: ['GET'] },
  async ({ params, searchParams }) => {
    const citySlug = validateCitySlug(params.citySlug);
    const routeSlug = validateRouteSlug(params.routeSlug);
    const lang: LanguageCode = searchParams.has('lang')
      ? validateLangParam(searchParams.get('lang'))
      : DEFAULT_LANGUAGE;

    const city = await findPublishedCityBySlug(citySlug);
    if (!city) {
      throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    }

    const route = await prisma.routeTemplate.findFirst({
      where: publishedRoutesWhere(city.id, { slug: routeSlug }),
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
        geometry: true,
        stops: {
          orderBy: { order: 'asc' },
          select: {
            order: true,
            visitTimeMin: true,
            note: true,
            site: { select: { slug: true, name: true, lat: true, lng: true } },
            place: { select: { slug: true, name: true, lat: true, lng: true } },
          },
        },
      },
    });

    if (!route) {
      throw new ApiError('NOT_FOUND', 'Rota bulunamadı.');
    }

    return Response.json({
      route: {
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
        ...(route.geometry ? { geometry: route.geometry } : {}),
        stops: route.stops.map((stop) => ({
          order: stop.order,
          ...(stop.visitTimeMin != null ? { visitTimeMin: stop.visitTimeMin } : {}),
          ...(stop.note ? { note: resolveTranslation(stop.note, lang) } : {}),
          ...(stop.site
            ? {
                site: {
                  slug: stop.site.slug,
                  name: resolveTranslation(stop.site.name, lang),
                  lat: stop.site.lat,
                  lng: stop.site.lng,
                },
              }
            : {}),
          ...(stop.place
            ? {
                place: {
                  slug: stop.place.slug,
                  name: resolveTranslation(stop.place.name, lang),
                  lat: stop.place.lat,
                  lng: stop.place.lng,
                },
              }
            : {}),
        })),
      },
    });
  },
);
