import type { LanguageCode } from '@/lib/providers/types';

/**
 * Kanonik dil whitelist'i — ADR-0005 / spec §7.3 (supportedLangs whitelist).
 *
 * Politika sahibi: i18n-content-security. `LanguageCode` union'ının TEK
 * kanonik tanımı `src/lib/providers/types.ts` içindedir; bu modül onu
 * yeniden tanımlamaz, yalnızca doğrulama helper'ları sunar.
 * Yeni dil eklenmesi whitelist genişletmesi + i18n-content-security onayı
 * gerektirir; spec dışı dil kabulü 400 döner.
 */

export const SUPPORTED_LANGUAGES: readonly LanguageCode[] = ['tr', 'en'];

export const DEFAULT_LANGUAGE: LanguageCode = 'tr';

export function isLanguageCode(value: unknown): value is LanguageCode {
  return (
    typeof value === 'string' &&
    (SUPPORTED_LANGUAGES as readonly string[]).includes(value)
  );
}

/**
 * Güvenli dil çözümleme: geçersiz/eksik değerde default dile düşer
 * (fail-safe, hata fırlatmaz — public yüzey için).
 */
export function resolveLanguageCode(value: unknown): LanguageCode {
  return isLanguageCode(value) ? value : DEFAULT_LANGUAGE;
}

/**
 * Public SAYFA dili çözümleme (spec §8.5'in sayfa yüzeyi karşılığı —
 * public-web uygulaması, kanonik whitelist'i yeniden kullanır).
 *
 * Karar (görev Faz 5): API'lerin aksine (invalid lang → 400, §21.3) SAYFALAR
 * geçersiz `?lang=` değerini REDDETMEZ, yok sayar ve güvenli dille fallback
 * yapar. Gerekçe: sayfalar navigasyon/SEO yüzeyidir; arama motorları ve
 * derin bağlantılar keyfi query parametreleri taşır — 400 sayfası yerine
 * varsayılan dilde render + varsayılan dile işaret eden canonical, hem
 * kullanıcı hem dizin kirliliği açısından güvenli davranıştır. Dil
 * whitelist'i yine de uygulanır: şehrin desteklemediği dil ASLA seçilmez.
 */
export function resolvePageLanguage(
  rawLang: unknown,
  city: { supportedLangs: readonly string[]; defaultLang: string },
): LanguageCode {
  if (isLanguageCode(rawLang) && city.supportedLangs.includes(rawLang)) {
    return rawLang;
  }
  return isLanguageCode(city.defaultLang) ? city.defaultLang : DEFAULT_LANGUAGE;
}
