import type { LanguageCode } from '@/lib/providers/types';
import { OfflinePackagesPanel } from '@/components/offline/OfflinePackagesPanel';

/**
 * Offline paket listesi yuvası — BOUNDARY (spec §14.3).
 *
 * Faz 6: yuva, map-3d-pwa'nın OfflinePackagesPanel'ini gösterir. Panel
 * paket listesini kanonik public API'den alır; her paket aktivasyon öncesi
 * SHA-256 checksum doğrulamasından geçer (spec §14.3 — StorageProvider
 * içinde ZORUNLU; bozuk paket reddedilir).
 */
export function OfflinePackagesSlot({
  citySlug,
  lang = 'tr',
}: {
  citySlug: string;
  lang?: LanguageCode;
}) {
  return <OfflinePackagesPanel citySlug={citySlug} lang={lang} />;
}
