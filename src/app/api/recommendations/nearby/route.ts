import { ApiError } from '@/lib/api-security/safeError';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import {
  getNearbyRecommendations,
  parseRecommendationQuery,
} from '@/lib/sponsors/ranking';

/**
 * GET /api/recommendations/nearby (spec §8.3, §12 — tümü).
 *
 * Yakındaki yemek/mola önerileri — TEK kanonik ranking yolu
 * (src/lib/sponsors/ranking.ts) çağrılır; bu route yalnızca HTTP bağlar:
 *
 *  - withApiHandler: metot kısıtı + publicRead rate limit + CORS + güvenli
 *    hata zarfı (§8.5)
 *  - Girdi doğrulama §12.3: type/radius/limit/lang/openNowOnly/showSponsored
 *    whitelist + bound; bilinmeyen query parametresi RED (§12.1 — istemciden
 *    sponsor boost parametresi KABUL EDİLMEZ)
 *  - Yalnızca published şehir + published mekan (kanonik published filtresi)
 *  - Sponsor limitleri/etiketi server-side (§12.7–§12.9)
 *  - Yanıt yalnızca gerekli alanlar; PII YOK (§8.5 output security)
 */
export const GET = withApiHandler(
  { rateLimit: 'publicRead', methods: ['GET'] },
  async ({ searchParams }) => {
    const query = parseRecommendationQuery(searchParams);

    const result = await getNearbyRecommendations(query);
    if (!result.ok) {
      throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    }

    return Response.json(
      {
        type: query.type,
        citySlug: query.citySlug,
        lang: query.lang,
        radiusMeters: query.radiusMeters,
        showSponsored: query.showSponsored,
        results: result.items.map((item) => ({
          id: item.placeId,
          slug: item.slug,
          name: item.name,
          category: item.category,
          lat: item.lat,
          lng: item.lng,
          distanceMeters: item.distanceMeters,
          openNow: item.openNow,
          sponsored: item.sponsored,
          ...(item.sponsored
            ? { label: item.label, sponsorshipId: item.sponsorshipId }
            : {}),
        })),
        sponsoredCount: result.items.filter((i) => i.sponsored).length,
        total: result.items.length,
      },
      { headers: { 'cache-control': 'no-store' } },
    );
  },
);
