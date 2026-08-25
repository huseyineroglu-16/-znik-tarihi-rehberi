import {
  DEFAULT_LANGUAGE,
  SUPPORTED_LANGUAGES,
} from '@/lib/i18n/languages';
import type { LanguageCode } from '@/lib/providers/types';

/**
 * Kanonik server-side translation doğrulama/çözümleme yolu
 * (i18n-content-security politikası; uygulama sahibi: backend-api).
 *
 * Translation alanları DB'de `Json` olarak `{ [lang]: string }` şeklinde
 * tutulur (ADR-0005). Bu modül:
 *  - `isValidTranslations`: anahtarlar YALNIZCA kanonik dil whitelist'inden
 *    olabilir; değerler string + uzunluk sınırlı; bilinmeyen anahtar RED.
 *  - `resolveTranslation`: istenen dil → default dil → ilk mevcut dil
 *    güvenli fallback zinciri; hiçbiri yoksa boş string (hata fırlatmaz).
 *
 * Admin yazma yolları (Faz 8) de aynı doğrulamayı ÇAĞIRIR; ikinci bir
 * sanitizer/validator YARATILMAZ (AGENTS.md §4).
 */

/** Tek bir translation değerinin uzunluk üst sınırı. */
export const TRANSLATION_VALUE_MAX_LENGTH = 10_000;

/** Bir translation objesinde bulunabilecek azami anahtar sayısı. */
export const TRANSLATION_MAX_KEYS = SUPPORTED_LANGUAGES.length;

export type Translations = Partial<Record<LanguageCode, string>>;

const SUPPORTED_SET: ReadonlySet<string> = new Set(SUPPORTED_LANGUAGES);

/**
 * Translation objesi doğrulaması (whitelist + uzunluk).
 * Rich text YOK — yalnızca düz string (i18n-content-security).
 */
export function isValidTranslations(value: unknown): value is Translations {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0 || entries.length > TRANSLATION_MAX_KEYS) return false;
  for (const [key, val] of entries) {
    if (!SUPPORTED_SET.has(key)) return false; // bilinmeyen dil anahtarı RED
    if (typeof val !== 'string') return false;
    if (val.length === 0 || val.length > TRANSLATION_VALUE_MAX_LENGTH) return false;
  }
  return true;
}

/**
 * Public render için güvenli çözümleme: istenen dil → default dil →
 * ilk mevcut anahtar. Bozuk/boş veride boş string döner (public yüzey
 * hata fırlatmaz — fail-safe).
 */
export function resolveTranslation(
  value: unknown,
  lang: LanguageCode = DEFAULT_LANGUAGE,
): string {
  if (!isValidTranslations(value)) return '';
  const translations = value as Translations;
  if (typeof translations[lang] === 'string') return translations[lang] as string;
  const fallback = translations[DEFAULT_LANGUAGE];
  if (typeof fallback === 'string') return fallback;
  const first = Object.values(translations)[0];
  return typeof first === 'string' ? first : '';
}
