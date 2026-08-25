/**
 * CDN varlık URL allowlist'i — spec §13.7 (og:image yalnızca CDN domain'i),
 * §9.1 (Image remote domains allowlist), §9.4 (CSP img-src CDN).
 *
 * Politika sahibi: seo-multicity; public render uygulaması: public-web.
 * NEXT_PUBLIC_CDN_BASE_URL https origin'i TEK güvenilir kaynaktır; env
 * tanımsız/geçersizse HİÇBİR dış görsel güvenli sayılmaz (fail-closed —
 * gallery/coverImage/og:image render edilmez).
 *
 * DEV İSTİSNASI: NODE_ENV production DEĞİLSE ve CDN env'siz çalışılıyorsa
 * (yerel geliştirme), same-origin `/media/public/<key>` yolları kabul
 * edilir — anahtar parçası kanonik isValidStorageKey ile doğrulanır (path
 * traversal yok). Üretim davranışı DEĞİŞMEZ (yalnız https CDN origin).
 */

import { isValidStorageKey } from '@/lib/upload/storage-key';

/** Trusted CDN origin'i; env tanımsız/geçersizse null. */
export function cdnOriginOrNull(): string | null {
  const raw = process.env.NEXT_PUBLIC_CDN_BASE_URL;
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

const MAX_ASSET_URL_LENGTH = 2048;

/** Dev-only same-origin media prefix'i (yerel media route'u). */
const DEV_LOCAL_MEDIA_PREFIX = '/media/public/';

/**
 * Dev'de same-origin `/media/public/<key>` kabulü (CDN env'siz yerel
 * geliştirme). Anahtar parçası kanonik isValidStorageKey ile doğrulanır;
 * üretimde her zaman false (fail-closed CDN politikası değişmez).
 */
function isAllowedDevLocalMediaUrl(raw: string): boolean {
  if (process.env.NODE_ENV === 'production') return false;
  if (!raw.startsWith(DEV_LOCAL_MEDIA_PREFIX)) return false;
  return isValidStorageKey(raw.slice(DEV_LOCAL_MEDIA_PREFIX.length));
}

/**
 * Görsel/medya URL'si trusted CDN origin'inden mi? (spec §13.7)
 * Yalnızca mutlak https URL'ler ve yalnızca CDN origin eşleşmesi kabul.
 * (Dev istisnası: same-origin /media/public/<key> — yukarıdaki not.)
 */
export function isAllowedCdnUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.length === 0) return false;
  if (raw.length > MAX_ASSET_URL_LENGTH) return false;
  if (isAllowedDevLocalMediaUrl(raw)) return true;
  const origin = cdnOriginOrNull();
  if (!origin) return false;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && url.origin === origin;
  } catch {
    return false;
  }
}

/** Gallery/coverImage gibi URL listelerinden yalnız CDN allowlist'tekileri süzer. */
export function filterAllowedCdnUrls(urls: readonly unknown[]): string[] {
  return urls.filter((u): u is string => isAllowedCdnUrl(u));
}
