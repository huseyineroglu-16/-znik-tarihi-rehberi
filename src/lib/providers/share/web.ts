import type { ShareOutcome, ShareProvider, ShareRequest } from '@/lib/providers/types';
import { canonicalOriginOrNull } from '@/lib/seo/site-url';

/**
 * Web ShareProvider adapter'ı (spec §15.2; §9.6 open redirect koruması).
 *
 * Sahiplik: map-3d-pwa. `navigator.share`/`navigator.clipboard` YALNIZCA bu
 * dosyada kullanılır.
 *
 * Güvenlik:
 *  - Paylaşım URL'si YALNIZCA internal canonical origin olabilir: kanonik
 *    `canonicalOriginOrNull()` (NEXT_PUBLIC_SITE_URL, https) ile origin
 *    eşleşmeyen URL PAYLAŞILMAZ (external URL enjeksiyonu/open redirect
 *    yüzeyi kapatılır — spec §9.6).
 *  - Metin alanları tarayıcı paylaşım sayfasına aktarılır; DOM'a yazılmaz
 *    (XSS yüzeyi yok).
 */

function isInternalCanonicalUrl(url: string): boolean {
  const origin = canonicalOriginOrNull();
  if (!origin) return false; // trusted origin yok → paylaşım yok (fail-closed)
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.origin === origin;
  } catch {
    return false;
  }
}

export function createWebShareProvider(): ShareProvider {
  return {
    isSupported(): boolean {
      return (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function'
      );
    },

    async share(request: ShareRequest): Promise<ShareOutcome> {
      if (!isInternalCanonicalUrl(request.url)) {
        // Internal canonical olmayan URL sessizce reddedilir (paylaşım yok).
        return 'cancelled';
      }
      if (typeof navigator === 'undefined') return 'unsupported';

      if (typeof navigator.share === 'function') {
        try {
          await navigator.share({
            title: request.title,
            text: request.text,
            url: request.url,
          });
          return 'shared';
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return 'cancelled';
          }
          // share API başarısız → clipboard fallback
        }
      }

      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
          await navigator.clipboard.writeText(request.url);
          return 'copied';
        } catch {
          return 'unsupported';
        }
      }
      return 'unsupported';
    },
  };
}
