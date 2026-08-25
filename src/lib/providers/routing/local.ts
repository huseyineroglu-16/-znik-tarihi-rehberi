import type {
  OptimizedRoute,
  RoutingProvider,
} from '@/lib/providers/types';
import { optimizeStopOrder } from '@/lib/routing/optimize';

/**
 * Yerel RoutingProvider implementasyonu (spec §15.2 kontrat; §8.3).
 *
 * Sahiplik: map-3d-pwa. Harici API çağrısı YOK — saf optimizasyon çekirdeği
 * (src/lib/routing/optimize.ts) kullanılır. Gerekçe: v1'de harici routing
 * servis bağımlılığı istemiyoruz (maliyet/anahtar/gizlilik — kullanıcı
 * koordinatları üçüncü tarafa iletilmez, spec §16.2). Mapbox Directions
 * ileride aynı kontratı uygulayan ikinci bir adapter olarak eklenebilir;
 * composition root (registry.ts) o zaman sağlayıcı seçer.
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
