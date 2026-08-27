import { getOrCreateAnonymousId } from '@/lib/collection/anonymous-id';
import { createWebAnalyticsProvider } from '@/lib/providers/analytics/web';
import { createWebAudioProvider } from '@/lib/providers/audio/web';
import { createWebGeolocationProvider } from '@/lib/providers/geolocation/web';
import { createMapboxMapProvider } from '@/lib/providers/map/mapbox/mapbox-adapter';
import { createWebNotificationProvider } from '@/lib/providers/notification/web';
import { createWebPlatformAdapter } from '@/lib/providers/platform/web';
import { createLocalRoutingProvider } from '@/lib/providers/routing/local';
// NOT (T3): `routing/mapbox-directions.ts` (server-only Mapbox Directions
// adapter'ı) BURAYA IMPORT EDİLMEZ — gizli Mapbox token'ını (server env)
// okur ve client bundle'a sızmaması gerekir. Yalnızca server-side API
// route'ları (backend-api) doğrudan kullanır; client tarafı yerel
// provider'la kalır.
import { createWebSearchProvider } from '@/lib/providers/search/web';
import { createWebShareProvider } from '@/lib/providers/share/web';
import { createWebStorageProvider } from '@/lib/providers/storage/web';
import type {
  ProviderRegistry,
  ProviderRegistryFactory,
} from '@/lib/providers/types';

/**
 * Provider composition root (spec §15.2–15.3).
 *
 * Sahiplik: map-3d-pwa. Domain/UI kodu provider'LARI DEĞİL kontratı ve bu
 * fabrikayı görür. Platform seçimi runtime detection ile yapılır (§15.3):
 *
 *   web        → createWebProviderRegistry() (bu faz)
 *   capacitor  → createCapacitorProviderRegistry() (sonraki faz; arayüz
 *                aşağıda açık bırakıldı — aynı kontrat, native adapter'lar)
 *
 * Capacitor seti hazır olana kadar native platformlarda GÜVENLİ WEB seti
 * fallback olarak kullanılır (spec §15.3 "Web fallback güvenli olur").
 */

/** Capacitor runtime göstergesi (native bundle'da global olarak enjekte edilir). */
interface CapacitorGlobal {
  readonly Capacitor?: {
    readonly isNativePlatform?: () => boolean;
    readonly getPlatform?: () => string;
  };
}

export function detectProviderPlatform(): 'web' | 'capacitor' {
  if (typeof window === 'undefined') return 'web';
  const capacitor = (window as unknown as CapacitorGlobal).Capacitor;
  return typeof capacitor?.isNativePlatform === 'function' &&
    capacitor.isNativePlatform()
    ? 'capacitor'
    : 'web';
}

/** Web provider seti — tüm capability'ler tarayıcı adapter'ları arkasında. */
export const createWebProviderRegistry: ProviderRegistryFactory = () => {
  const storage = createWebStorageProvider();
  return {
    map: createMapboxMapProvider(),
    routing: createLocalRoutingProvider(),
    search: createWebSearchProvider(),
    geolocation: createWebGeolocationProvider(),
    storage,
    audio: createWebAudioProvider(),
    share: createWebShareProvider(),
    notification: createWebNotificationProvider(),
    analytics: createWebAnalyticsProvider(() =>
      getOrCreateAnonymousId(storage),
    ),
    platform: createWebPlatformAdapter(),
  };
};

/**
 * Capacitor provider seti — SONRAKİ FAZ (v1 kapsamı dışı, spec §15).
 * Aynı ProviderRegistry kontratını uygulayacak; MapProvider MapLibre/native,
 * GeolocationProvider Capacitor Geolocation vb. olacak. Arayüz şimdiden
 * sabitlenir ki composition root değişmeden set değiştirilebilsin.
 */
export const createCapacitorProviderRegistry: ProviderRegistryFactory =
  () => {
    // Bilinçli v1 kararı: native set hazır değil → güvenli web seti.
    // (Yerine yarı-native karışık set koymak §15.3 feature-detection kuralını
    // deler; tam set gelene kadar web fallback en güvenli davranıştır.)
    if (typeof console !== 'undefined') {
      console.info(
        '[providers] capacitor registry not implemented yet; using safe web fallback (spec §15.3)',
      );
    }
    return createWebProviderRegistry();
  };

let cachedRegistry: ProviderRegistry | null = null;

/** Uygulama genelinde tek registry örneği (client-side). */
export function getProviderRegistry(): ProviderRegistry {
  if (!cachedRegistry) {
    cachedRegistry =
      detectProviderPlatform() === 'capacitor'
        ? createCapacitorProviderRegistry()
        : createWebProviderRegistry();
  }
  return cachedRegistry;
}

/** Test/temizlik için cache sıfırlama. */
export function resetProviderRegistryCache(): void {
  cachedRegistry = null;
}
