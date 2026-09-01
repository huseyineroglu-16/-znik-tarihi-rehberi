import type { MarkerIconId } from './types';

/** Closed set of available category icon IDs available to admin for category configuration.
 *  Owner: project-architecture. Must stay in sync with MarkerIconId union.
 *  Additions require spec amendment.
 *  Includes general-purpose icons for custom or fallback use. */
export const CATEGORY_ICON_IDS: readonly MarkerIconId[] = [
  'site', 'cafe', 'restaurant',
  'mosque', 'museum', 'tomb', 'monument', 'ruins', 'church',
  'hamam', 'bridge', 'tower', 'fountain', 'library', 'madrasa',
  'bazaar', 'castle',
];

/** Display labels for all MarkerIconId values (emoji + Turkish label).
 *  Used in admin UI icon picker and map rendering. */
export const CATEGORY_ICON_LABELS: Record<MarkerIconId, string> = {
  site: '🏛️ Varsayılan',
  cafe: '☕ Kafe',
  restaurant: '🍽️ Restoran',
  photo_point: '📷 Fotoğraf',
  mosque: '🕌 Cami',
  museum: '🏛️ Müze',
  tomb: '🪦 Türbe',
  monument: '🗿 Anıt',
  ruins: '🏚️ Harabe',
  church: '⛪ Kilise',
  hamam: '🛁 Hamam',
  bridge: '🌉 Köprü',
  tower: '🗼 Kule',
  fountain: '⛲ Çeşme',
  library: '📚 Kütüphane',
  madrasa: '📖 Medrese',
  bazaar: '🏪 Çarşı',
  castle: '🏰 Kale',
};