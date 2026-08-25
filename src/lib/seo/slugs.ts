/**
 * URL slug güvenliği — spec §13.2 (politika sahibi: seo-multicity).
 *
 * Statik route segmentinin dinamik segmentten öncelikli olduğuna GÜVENİLMEZ
 * (blueprint §3): slug validasyonu server-side whitelist/DB doğrulamasıdır.
 * Path traversal, encoded bypass ve rezerve slug'lar burada reddedilir.
 */

/** Şehir slug'ı olarak kullanılamayacak rezerve/top-level segmentler. */
export const RESERVED_CITY_SLUGS: ReadonlySet<string> = new Set([
  'admin',
  'api',
  'e',
  'eser',
  'site',
  'offline',
  'robots.txt',
  'sitemap.xml',
]);

/** Rota slug'ı olarak kullanılamayacak rezerve segmentler (statik route'lar). */
export const RESERVED_ROUTE_SLUGS: ReadonlySet<string> = new Set(['olustur']);

/** URL-safe lowercase slug: lowercase harf/rakam, tek tire ile ayrılmış. */
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const MAX_SLUG_LENGTH = 100;

/**
 * Genel slug format doğrulaması (spec §13.2):
 * lowercase URL-safe, path traversal karakterleri içermez, çift slash /
 * encoded bypass normalize edilemez → doğrudan reddedilir.
 */
export function isValidSlugFormat(slug: string): boolean {
  if (typeof slug !== 'string') return false;
  if (slug.length === 0 || slug.length > MAX_SLUG_LENGTH) return false;
  return SLUG_PATTERN.test(slug);
}

/**
 * citySlug doğrulaması: format + rezerve slug reddi.
 * DB'de published city kontrolü içerik fazında (backend-api) eklenir;
 * buradaki kontrol onun yerine geçmez, önündeki savunma katmanıdır.
 */
export function isValidCitySlug(citySlug: string): boolean {
  if (!isValidSlugFormat(citySlug)) return false;
  return !RESERVED_CITY_SLUGS.has(citySlug);
}

/** routeSlug doğrulaması: format + rezerve slug reddi (örn. `olustur`). */
export function isValidRouteSlug(routeSlug: string): boolean {
  if (!isValidSlugFormat(routeSlug)) return false;
  return !RESERVED_ROUTE_SLUGS.has(routeSlug);
}

/**
 * Varsayılan şehir slug'ı (spec §13.1 "/ → /iznik"; §13.8 legacy redirect
 * hedefleri /{defaultCity}/eser/{slug}).
 *
 * Kaynak: NEXT_PUBLIC_DEFAULT_CITY_SLUG (server config — client-controlled
 * DEĞİL). Env tanımsız/geçersizse spec'in sabit varsayılanı 'iznik' kullanılır.
 */
export function resolveDefaultCitySlug(): string {
  const raw = process.env.NEXT_PUBLIC_DEFAULT_CITY_SLUG;
  if (typeof raw === 'string' && isValidCitySlug(raw)) return raw;
  return 'iznik';
}
