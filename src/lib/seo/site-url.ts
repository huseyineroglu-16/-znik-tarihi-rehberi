/**
 * Güvenilir site origin'i — redirect hedefleri için TEK kanonik kaynak
 * (spec §9.6 open redirect, §13.3 trusted host; güvenlik incelemesi L-2).
 *
 * Sahiplik: seo-multicity (canonical URL politikası).
 *
 * NEXT_PUBLIC_SITE_URL (https zorunlu) tanımlıysa origin BUNDAN türetilir;
 * Host header'ı ASLA güvenilmez kaynak olarak kullanılmaz (Host header
 * injection ile open redirect).
 *
 * Fail-closed (güvenlik incelemesi Y-1): NODE_ENV=production'da env
 * tanımsız/geçersizse istek origin'ine (Host header türevi) fallback
 * YAPILMAZ — trustedSiteOrigin güvenli hata fırlatır (yanlış yapılandırılmış
 * üretim dağıtımı sessizce saldırgan kontrollü redirect hedefi üretmez;
 * env'in set olduğu release-gate ile ayrıca doğrulanır). Development/test
 * ortamında istek origin'ine güvenli fallback korunur.
 */

/** Origin geçerli bir https URL'siyse origin, yoksa null. */
export function httpsOriginOrNull(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * Redirect hedefleri için güvenilir base origin.
 *
 * @param fallbackOrigin — env yoksa kullanılacak origin (istek URL'inden
 *   türetilmiş; yalnızca development/test'te, yalnızca path inşası için
 *   kullanılır, dış URL değil).
 * @throws NODE_ENV=production'da NEXT_PUBLIC_SITE_URL tanımsız/geçersizse
 *   (Y-1 fail-closed — Host header fallback'i KAPALI).
 */
export function trustedSiteOrigin(fallbackOrigin: string): string {
  const envOrigin = httpsOriginOrNull(process.env.NEXT_PUBLIC_SITE_URL);
  if (envOrigin) return envOrigin;
  if (process.env.NODE_ENV === 'production') {
    // Y-1: production'da user-controlled origin ile redirect hedefi ÜRETİLMEZ.
    throw new Error(
      'trustedSiteOrigin: NEXT_PUBLIC_SITE_URL must be set to a valid https URL in production (fail-closed).',
    );
  }
  return fallbackOrigin;
}

/**
 * Public metadata yüzeyi (canonical/hreflang/og:url — spec §13.3, §13.7)
 * için trusted origin: yalnızca env'den, ASLA istek/Host türevli değilden.
 *
 * Origin yoksa null döner → çağıran canonical/og:url ÜRETMEZ (user-controlled
 * canonical YASAK; metadata yüzeyi sayfayı çökertmeden fail-closed davranır:
 * canonical/alternates belirtilmeden render edilir, release-gate env'i
 * üretimde zorunlu kılar).
 */
export function canonicalOriginOrNull(): string | null {
  return httpsOriginOrNull(process.env.NEXT_PUBLIC_SITE_URL);
}
