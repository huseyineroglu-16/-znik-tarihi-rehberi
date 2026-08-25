import type {
  CitySlug,
  LanguageCode,
  SearchProvider,
  SearchResponse,
} from '@/lib/providers/types';

/**
 * Web SearchProvider adapter'ı (spec §15.2; §8.3 GET /api/search).
 *
 * Sahiplik: map-3d-pwa. Arama SUNUCU tarafında yapılır (injection koruması,
 * published filtre, rate limit server'da); client adapter yalnızca kanonik
 * public API'yi çağırır ve yanıtı kontrat tipine eşler. Yerel arama
 * implementasyonu/fork YOK (AGENTS.md §4).
 */

interface ApiSearchResponse {
  results?: {
    sites?: Array<{ slug: string; name: string; category?: string; lat?: number; lng?: number }>;
    places?: Array<{ slug: string; name: string; category?: string; lat?: number; lng?: number }>;
  };
}

export function createWebSearchProvider(
  fetchImpl: typeof fetch = fetch,
): SearchProvider {
  return {
    async search(input: {
      query: string;
      citySlug: CitySlug;
      lang: LanguageCode;
      limit: number;
    }): Promise<SearchResponse> {
      const params = new URLSearchParams({
        q: input.query,
        citySlug: input.citySlug,
        lang: input.lang,
      });
      let response: Response;
      try {
        response = await fetchImpl(`/api/search?${params.toString()}`, {
          credentials: 'same-origin',
        });
      } catch {
        return { items: [], total: 0 };
      }
      if (!response.ok) return { items: [], total: 0 };

      const body = (await response.json()) as ApiSearchResponse;
      const sites = body.results?.sites ?? [];
      const places = body.results?.places ?? [];

      const items = [
        ...sites.map((s) => ({
          type: 'site' as const,
          id: s.slug,
          slug: s.slug,
          title: s.name,
          snippet: s.category,
          ...(typeof s.lat === 'number' && typeof s.lng === 'number'
            ? { position: { lat: s.lat, lng: s.lng } as const }
            : {}),
        })),
        ...places.map((p) => ({
          type: 'place' as const,
          id: p.slug,
          slug: p.slug,
          title: p.name,
          snippet: p.category,
          ...(typeof p.lat === 'number' && typeof p.lng === 'number'
            ? { position: { lat: p.lat, lng: p.lng } as const }
            : {}),
        })),
      ].slice(0, Math.max(0, input.limit));

      return { items, total: items.length };
    },
  };
}
