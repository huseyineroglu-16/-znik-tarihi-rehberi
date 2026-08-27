import type {
  OptimizedRoute,
  RoutingProvider,
} from '@/lib/providers/types';
import { optimizeStopOrder } from '@/lib/routing/optimize';

/**
 * Yerel RoutingProvider implementasyonu (spec §15.2 kontrat; §8.3).
 *
 * Sahiplik: map-3d-pwa. Harici API çağrısı YOK — saf optimizasyon çekirdeği
 * (src/lib/routing/optimize.ts) kullanılır. /api/routes/optimize bu
 * sağlayıcıyı yalnızca `ROUTING_PROVIDER=local` seçtiğinde kullanır
 * (approximate: true — mesafe/süre düz çizgi yaklaşımıdır). Default
 * sağlayıcı Mapbox Directions adapter'ıdır; koordinatların anlık olarak
 * Mapbox'a iletilmesi bilinçli ve ADR-0010 ile belgelenmiş sapmadır
 * (docs/adr/). Hata durumunda bu sağlayıcıya sessiz fallback YASAKTIR.
 */
export function createLocalRoutingProvider(): RoutingProvider {
  return {
    async optimizeStops(input): Promise<OptimizedRoute> {
      // Guard: kontrat arayüzünden gelen çağrılarda da sınır zorunlu
      // (API katmanı zaten 400 döner; burada fail-closed).
      return optimizeStopOrder(input);
    },
  };
}
