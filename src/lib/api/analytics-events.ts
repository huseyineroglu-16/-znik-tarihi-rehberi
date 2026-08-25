/**
 * Analytics event adı whitelist'i (spec §12.11, §16.4).
 *
 * Sahiplik: backend-api. §12.11 sponsor eventleri spec'ten birebir;
 * genel PWA eventleri backend-api politika eklentisidir (spec §12.11
 * yalnızca sponsor setini tanımlar). Yeni event eklemek bu whitelist'in
 * kod incelemesiyle genişletilmesini gerektirir — istemci serbest isim
 * gönderemez.
 */

/** §12.11 sponsor eventleri — spec'ten birebir. */
export const SPONSOR_EVENT_NAMES = [
  'sponsor_viewed',
  'sponsor_clicked',
  'sponsor_call_clicked',
  'sponsor_route_added',
  'sponsor_place_opened',
] as const;

/** Genel PWA eventleri — backend-api politika eklentisi. */
export const GENERAL_EVENT_NAMES = [
  'page_view',
  'site_viewed',
  'audio_played',
  'route_viewed',
  'qr_scanned',
  'offline_package_downloaded',
] as const;

export const ANALYTICS_EVENT_NAMES = [
  ...SPONSOR_EVENT_NAMES,
  ...GENERAL_EVENT_NAMES,
] as const;

export type AnalyticsEventName = (typeof ANALYTICS_EVENT_NAMES)[number];

/** §12.11 sponsor payload alan whitelist'i. */
export const SPONSOR_PAYLOAD_FIELDS = [
  'placeId',
  'sponsorshipId',
  'campaign',
  'distanceMeters',
  'position',
  'citySlug',
  'lang',
] as const;
