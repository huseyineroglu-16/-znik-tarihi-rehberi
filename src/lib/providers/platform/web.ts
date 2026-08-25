import type {
  PlatformAdapter,
  PlatformCapabilities,
  PlatformId,
  SecureKeyValueStore,
} from '@/lib/providers/types';

/**
 * Web PlatformAdapter implementasyonu (spec §15.3–15.4).
 *
 * Sahiplik: map-3d-pwa. Feature detection olmadan yetenek KULLANILMAZ;
 * tüm capability'ler runtime detection ile üretilir (§15.3).
 *
 * Kurallar:
 *  - platform: 'web' (Capacitor adapter'ı ios/android döner; registry seçer).
 *  - secureStorage: web'de null — tarayıcıda token/ssecret saklama YOKTUR
 *    (spec §14.4, §15.4); admin oturumu HttpOnly cookie'dadır, client
 *    storage'a HİÇBİR secret yazılmaz. null → çağıran güvenli fallback yapar.
 *  - openExternalUrl: rel=noopener,noreferrer (spec §11.3).
 *  - onDeepLink: web'de no-op (derin bağlantılar normal URL navigasyonuyla
 *    işlenir; QR URL'leri server-side internal allowlist'ten geçer —
 *    /api/qr/{city}/{site}, spec §15.4). Capacitor adapter'ı bu kancayı
 *    universal link doğrulamasıyla dolduracaktır.
 */

function detectCapabilities(): PlatformCapabilities {
  const hasNavigator = typeof navigator !== 'undefined';
  return {
    geolocation: hasNavigator && navigator.geolocation !== undefined,
    notifications: typeof window !== 'undefined' && 'Notification' in window,
    share: hasNavigator && typeof navigator.share === 'function',
    // Web'de güvenli depo YOK (secret saklanmaz) → capability false.
    secureStorage: false,
    haptics: hasNavigator && typeof navigator.vibrate === 'function',
    offlinePackages:
      typeof indexedDB !== 'undefined' &&
      typeof crypto !== 'undefined' &&
      crypto.subtle !== undefined,
  };
}

export function createWebPlatformAdapter(): PlatformAdapter {
  return {
    platform: 'web' as PlatformId,

    getCapabilities(): PlatformCapabilities {
      return detectCapabilities();
    },

    getSecureStorage(): SecureKeyValueStore | null {
      // Bilinçli karar: web'de secure storage sunulmaz (§14.4/§15.4).
      // sessionStorage tabanlı sahte bir "secure" depo YARATILMAZ — secret
      // saklama yanılsaması güvenlik açısından daha kötüdür (fail-closed).
      return null;
    },

    openExternalUrl(url: string): void {
      if (typeof window === 'undefined') return;
      // HttpUrl kontratla şema zaten kısıtlı; noopener+noreferrer zorunlu.
      window.open(url, '_blank', 'noopener,noreferrer');
    },

    onDeepLink(): () => void {
      // Web: derin bağlantı = normal navigasyon; ek işleme yok.
      return () => undefined;
    },
  };
}
