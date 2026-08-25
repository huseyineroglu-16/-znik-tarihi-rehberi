/**
 * Dış bağlantı URL güvenliği — spec §9.5 (href scheme whitelist: http/https;
 * javascript:, data:, file:, vbscript: RED).
 *
 * Public render yüzeyi (public-web) için tek doğrulayıcı; DB'deki
 * place.website/menuUrl/instagram gibi alanlar render öncesi buradan geçer.
 * Bu modül kanonik api-security primitiflerinin KOPYASI DEĞİL, onların
 * sayfa render yüzeyindeki uygulamasıdır (AGENTS.md §4).
 */

const MAX_EXTERNAL_URL_LENGTH = 2048;
const ALLOWED_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

/**
 * Dış bağlantı için güvenli URL: yalnızca http/https şeması.
 * Güvenilmez girdide null döner → çağıran <a href> ÜRETMEZ (metin kalır).
 * URL constructor tabanlı ayrıştırma; kontrol karakteri içeren girdiler
 * new URL tarafından reddedilir/sterilize edilir, şema whitelist'i yine de
 * tek güvenilir karardır.
 */
export function safeExternalHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  if (raw.length > MAX_EXTERNAL_URL_LENGTH) return null;
  // Kontrol karakterleri (CRLF header/newline injection yüzeyi) erken red
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (!ALLOWED_PROTOCOLS.has(url.protocol)) return null;
  return url.toString();
}
