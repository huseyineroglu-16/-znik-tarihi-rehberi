/**
 * Admin API yol sözleşmeleri — TEK izolasyon noktası (spec §8.4).
 *
 * Sahiplik: admin-frontend. Backend endpoint'leri paralel görevde YAZILDI;
 * tüm ekranlar URL'lerini BURADAN alır (görev Faz 8B kısıtı: "fetch
 * katmanını izole tut"). endpoints.test.ts bu dosyadaki yolların diskte
 * gerçek route.ts dosyasına çözümlendiğini doğrular — sözleşme koparsa
 * test düşer.
 *
 * SÖZLEŞME DURUMU: media/{type} LİSTE ucu ve places/{id} PATCH/DELETE
 * backend'de YAZILDI (media zarf anahtarı `media`; places soft-delete).
 * Bekleyen uç YOK.
 */

/** Medya türleri — kanonik whitelist src/lib/upload/media.ts ile birebir. */
export const ADMIN_MEDIA_TYPES = ['site_model', 'map_model', 'audio'] as const;

export type AdminMediaType = (typeof ADMIN_MEDIA_TYPES)[number];

/** Medya moderasyon eylemleri (spec §10.4 publish-gate akışı). */
export const ADMIN_MEDIA_ACTIONS = ['approve', 'reject', 'publish', 'unpublish'] as const;

export type AdminMediaAction = (typeof ADMIN_MEDIA_ACTIONS)[number];

/** Admin API yolları — spec §8.4 sözleşme yüzeyi. */
export const ADMIN_API = {
  logout: '/api/admin/auth/logout',

  // Şehirler (§8.4 GET/POST /api/admin/cities, PATCH/DELETE /{id})
  cities: '/api/admin/cities',
  city: (id: string) => `/api/admin/cities/${id}`,

  // Eserler (§8.4 GET/POST /api/admin/sites, PATCH/DELETE /{id})
  sites: '/api/admin/sites',
  site: (id: string) => `/api/admin/sites/${id}`,
  /** Esere SiteModel yükleme (multipart). */
  siteModels: (siteId: string) => `/api/admin/sites/${siteId}/models`,

  // Bağımsız 3D model (multipart POST).
  mapModels: '/api/admin/map-models',

  // Ses (multipart POST).
  audios: '/api/admin/audios',

  // Medya moderasyon/yayın eylemleri — approve/reject/publish/unpublish
  // (publish-gate: publish APPROVED + CLEAN gerektirir, §10.4).
  mediaAction: (type: AdminMediaType, id: string, action: AdminMediaAction) =>
    `/api/admin/media/${type}/${id}/${action}`,
  /** Medya durum LİSTESİ — yanıt zarfı `{ media: [...] }`. */
  mediaList: (type: AdminMediaType) => `/api/admin/media/${type}`,

  // Mekanlar & sponsorluklar (§8.4)
  places: '/api/admin/places',
  /** Mekan PATCH/DELETE (soft-delete — ADR-0009). */
  place: (id: string) => `/api/admin/places/${id}`,
  placeSponsorships: (placeId: string) => `/api/admin/places/${placeId}/sponsorships`,
  sponsorship: (id: string) => `/api/admin/sponsorships/${id}`,

  // Rotalar (§8.4 GET/POST /api/admin/routes, PATCH/DELETE /{id})
  routes: '/api/admin/routes',
  route: (id: string) => `/api/admin/routes/${id}`,

  // Kategoriler
  categories: '/api/admin/categories',
  category: (id: string) => `/api/admin/categories/${id}`,
  categoryIcons: '/api/admin/category-icons',

  // QR üretimi (§8.4 POST — canonical path döner; mutlak URL ÜRETMEZ)
  qrGenerate: '/api/admin/qr/generate',

  // Analitik (§8.4 GET /api/admin/analytics/summary)
  analyticsSummary: '/api/admin/analytics/summary',

  // Audit log (§8.4 GET /api/admin/audit-logs)
  auditLogs: '/api/admin/audit-logs',
} as const;

/** Sayfalama parametreleri (spec §8.1: page/pageSize, pageSize ≤ 100). */
export function withPagination(
  params: Record<string, string | number | undefined>,
  page = 1,
  pageSize = 20,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  search.set('page', String(Math.max(1, Math.trunc(page))));
  search.set('pageSize', String(Math.min(100, Math.max(1, Math.trunc(pageSize)))));
  const query = search.toString();
  return query.length > 0 ? `?${query}` : '';
}
