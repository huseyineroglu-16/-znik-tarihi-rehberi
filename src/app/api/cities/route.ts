import { prisma } from '@/lib/db/prisma';
import { publishedCityWhere } from '@/lib/db/published';
import { resolveTranslation } from '@/lib/i18n/translations';
import { DEFAULT_LANGUAGE } from '@/lib/i18n/languages';
import type { LanguageCode } from '@/lib/providers/types';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { validateLangParam } from '@/lib/api-security/validate';

/**
 * GET /api/cities (spec §8.3) — aktif şehir listesi.
 *
 * Güvenlik: yalnız published şehirler (kanonik publishedCityWhere);
 * response yalnızca gerekli public alanları içerir — internal id ve
 * admin alanları (coverImage yönetimi hariç meta) DÖNMEZ.
 */

export const GET = withApiHandler(
  { rateLimit: 'publicRead', methods: ['GET'] },
  async ({ searchParams }) => {
    const lang: LanguageCode = searchParams.has('lang')
      ? validateLangParam(searchParams.get('lang'))
      : DEFAULT_LANGUAGE;

    const cities = await prisma.city.findMany({
      where: publishedCityWhere(),
      select: {
        slug: true,
        name: true,
        country: true,
        centerLat: true,
        centerLng: true,
        defaultZoom: true,
        defaultLang: true,
        supportedLangs: true,
        themeColor: true,
      },
      orderBy: { slug: 'asc' },
    });

    return Response.json({
      cities: cities.map((city) => ({
        slug: city.slug,
        name: resolveTranslation(city.name, lang),
        country: city.country,
        centerLat: city.centerLat,
        centerLng: city.centerLng,
        defaultZoom: city.defaultZoom,
        defaultLang: city.defaultLang,
        supportedLangs: city.supportedLangs,
        ...(city.themeColor ? { themeColor: city.themeColor } : {}),
      })),
    });
  },
);
