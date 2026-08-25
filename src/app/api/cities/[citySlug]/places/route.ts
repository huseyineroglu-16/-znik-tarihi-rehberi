import { ApiError } from '@/lib/api-security/safeError';
import {
  validateCitySlug,
  validateLangParam,
  validateLatitude,
  validateLongitude,
  validatePagination,
  validateRadiusMeters,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { publishedPlacesWhere } from '@/lib/db/published';
import { prisma } from '@/lib/db/prisma';
import { resolveTranslation } from '@/lib/i18n/translations';
import { DEFAULT_LANGUAGE } from '@/lib/i18n/languages';
import type { LanguageCode } from '@/lib/providers/types';

/**
 * GET /api/cities/{citySlug}/places (spec §8.3) — mekan listesi.
 *
 * Güvenlik: published (mekan + şehir); opsiyonel konum filtresi
 * lat+lng+radius BİRLİKTE gelir ve validate edilir (radius ≤ 50 km);
 * bbox ön filtre + haversine kesin filtre; yalnızca public alanlar.
 */

const EARTH_RADIUS_METERS = 6_371_000;

function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(a));
}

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

    // Opsiyonel konum filtresi: üçü birlikte zorunlu (yarım filtre reddi).
    const hasLat = searchParams.has('lat');
    const hasLng = searchParams.has('lng');
    const hasRadius = searchParams.has('radius');
    let center: { lat: number; lng: number; radius: number } | undefined;
    if (hasLat || hasLng || hasRadius) {
      if (!hasLat || !hasLng || !hasRadius) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
          details: {
            fields: [
              { field: 'lat,lng,radius', reason: 'üçü birlikte gereklidir' },
            ],
          },
        });
      }
      center = {
        lat: validateLatitude(searchParams.get('lat')),
        lng: validateLongitude(searchParams.get('lng')),
        radius: validateRadiusMeters(searchParams.get('radius')),
      };
    }

    // Radius ön filtresi: kaba bbox (kuzey-güney 1°≈111km; doğu-batu cos ile).
    const where = publishedPlacesWhere(
      city.id,
      center
        ? {
            lat: {
              gte: center.lat - center.radius / 111_000,
              lte: center.lat + center.radius / 111_000,
            },
            lng: {
              gte:
                center.lng -
                center.radius / (111_000 * Math.max(0.1, Math.cos((center.lat * Math.PI) / 180))),
              lte:
                center.lng +
                center.radius / (111_000 * Math.max(0.1, Math.cos((center.lat * Math.PI) / 180))),
            },
          }
        : undefined,
    );

    const places = await prisma.place.findMany({
      where,
      select: {
        slug: true,
        name: true,
        category: true,
        tags: true,
        description: true,
        lat: true,
        lng: true,
        priceLevel: true,
        familyFriendly: true,
        outdoor: true,
        indoor: true,
      },
      orderBy: { slug: 'asc' },
    });

    // Kesin mesafe filtresi + sayfalama (bbox kabalaştırması düzeltilir).
    const filtered = center
      ? places.filter(
          (p) => haversineMeters(center.lat, center.lng, p.lat, p.lng) <= center.radius,
        )
      : places;
    const total = filtered.length;
    const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

    return Response.json({
      places: paged.map((place) => ({
        slug: place.slug,
        name: resolveTranslation(place.name, lang),
        category: place.category,
        tags: place.tags,
        ...(place.description
          ? { description: resolveTranslation(place.description, lang) }
          : {}),
        lat: place.lat,
        lng: place.lng,
        ...(place.priceLevel ? { priceLevel: place.priceLevel } : {}),
        familyFriendly: place.familyFriendly,
        outdoor: place.outdoor,
        indoor: place.indoor,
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
