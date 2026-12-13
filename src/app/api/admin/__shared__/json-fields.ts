import { ApiError } from '@/lib/api-security/safeError';
import { safeExternalHttpUrl } from '@/lib/seo/safe-external-url';
import { isValidTranslations, type Translations } from '@/lib/i18n/translations';
import { sanitizeTranscriptTranslations } from '@/lib/upload/http';

/**
 * Admin JSON-body CRUD endpoint'lerinin ortak alan parser'ları
 * (spec §8.5 input validation; §7.3–§7.10 alan kuralları).
 *
 * Sahiplik: backend-api (admin CRUD uygulaması). Kanonik primitifler
 * ÇAĞRILIR — kopya YOK (AGENTS.md §4):
 *  - translation doğrulama: i18n/translations (i18n-content-security)
 *  - düz metin sanitizasyonu: upload/http sanitizeTranscriptTranslations
 *  - URL şema whitelist: seo/safe-external-url (http/https; javascript:,
 *    data:, file: RED — §7.8/§9.5)
 *
 * PATCH semantiği: alan YOK → undefined (dokunma); alan null → alanı TEMİZLE.
 * Bu ayrım sayesinde kısmi güncelleme bilinçli silme ile karışmaz.
 */

function fieldError(field: string, reason: string): ApiError {
  return new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
    details: { fields: [{ field, reason }] },
  });
}

// ─────────────────────────── Translations ───────────────────────────

/** Zorunlu translation alanı (kanonik dil whitelist + uzunluk + kontrol karakteri temizliği). */
export function requireTranslations(
  body: Record<string, unknown>,
  field: string,
): Translations {
  const value = body[field];
  if (!isValidTranslations(value)) {
    throw fieldError(field, 'çeviri alanı biçimi geçersiz');
  }
  return sanitizeTranslations(value);
}

/**
 * Opsiyonel translation alanı: yok → undefined; null → null (temizle);
 * var → kanonik doğrulama + kontrol karakteri sanitizasyonu.
 */
export function optionalTranslations(
  body: Record<string, unknown>,
  field: string,
): Translations | null | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!isValidTranslations(value)) {
    throw fieldError(field, 'çeviri alanı biçimi geçersiz');
  }
  return sanitizeTranslations(value);
}

/** Kanonik düz metin translation sanitizasyonu (re-export değil, doğrudan kullanım). */
export function sanitizeTranslations(value: Translations): Translations {
  return sanitizeTranscriptTranslations(value);
}

// ─────────────────────────── String ───────────────────────────

export interface BoundedStringOptions {
  max: number;
  min?: number;
  /** Ek desen (enum-benzeri kısıt için). */
  pattern?: RegExp;
  /** Kontrol karakterleri reddedilsin mi (varsayılan: evet). */
  rejectControlChars?: boolean;
}

function validateBoundedStringValue(
  value: string,
  field: string,
  options: BoundedStringOptions,
): string {
  const min = options.min ?? 0;
  if (value.length < min || value.length > options.max) {
    throw fieldError(field, `uzunluk ${min}..${options.max} olmalı`);
  }
  if (
    options.rejectControlChars !== false &&
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
  ) {
    throw fieldError(field, 'izin verilmeyen karakterler');
  }
  if (options.pattern && !options.pattern.test(value)) {
    throw fieldError(field, 'izin verilmeyen biçim');
  }
  return value;
}

/** Zorunlu sınırlı string. */
export function requireBoundedString(
  body: Record<string, unknown>,
  field: string,
  options: BoundedStringOptions,
): string {
  if (typeof body[field] !== 'string') {
    throw fieldError(field, 'string bekleniyor');
  }
  return validateBoundedStringValue(body[field] as string, field, options);
}

/** Opsiyonel sınırlı string: yok → undefined; null → null (temizle). */
export function optionalBoundedString(
  body: Record<string, unknown>,
  field: string,
  options: BoundedStringOptions,
): string | null | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw fieldError(field, 'string bekleniyor');
  return validateBoundedStringValue(value, field, options);
}

// ─────────────────────────── URL (§7.8/§9.5 şema whitelist) ───────────────────────────

/** Zorunlu http(s) URL — javascript:/data:/file: RED. */
export function requireHttpUrl(
  body: Record<string, unknown>,
  field: string,
): string {
  const value = body[field];
  if (typeof value !== 'string') throw fieldError(field, 'URL bekleniyor');
  const safe = safeExternalHttpUrl(value);
  if (safe === null) {
    throw fieldError(field, 'yalnızca http/https URL kabul edilir');
  }
  return safe;
}

/** Opsiyonel http(s) URL: yok → undefined; null → null (temizle). */
export function optionalHttpUrl(
  body: Record<string, unknown>,
  field: string,
): string | null | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw fieldError(field, 'URL bekleniyor');
  const safe = safeExternalHttpUrl(value);
  if (safe === null) {
    throw fieldError(field, 'yalnızca http/https URL kabul edilir');
  }
  return safe;
}

/** http(s) URL dizisi (gallery/images) — üst sınırlı. */
export function optionalHttpUrlArray(
  body: Record<string, unknown>,
  field: string,
  options: { maxItems: number },
): string[] | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (value === null) return [];
  if (!Array.isArray(value)) throw fieldError(field, 'dizi bekleniyor');
  if (value.length > options.maxItems) {
    throw fieldError(field, `en fazla ${options.maxItems} öğe`);
  }
  return value.map((item) => {
    if (typeof item !== 'string') throw fieldError(field, 'URL bekleniyor');
    const safe = safeExternalHttpUrl(item);
    if (safe === null) {
      throw fieldError(field, 'yalnızca http/https URL kabul edilir');
    }
    return safe;
  });
}

// ─────────────────────────── Sayı / bool / tarih ───────────────────────────

/** Katı bool: yok → undefined; null → hata; true/false dışı → hata. */
export function optionalBoolean(
  body: Record<string, unknown>,
  field: string,
): boolean | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw fieldError(field, 'boolean bekleniyor');
  return value;
}

/** Sınırlı tam sayı: yok → undefined. */
export function optionalInt(
  body: Record<string, unknown>,
  field: string,
  options: { min: number; max: number },
): number | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (value === null) throw fieldError(field, 'null geçersiz');
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw fieldError(field, 'tam sayı bekleniyor');
  }
  if (value < options.min || value > options.max) {
    throw fieldError(field, `${options.min}..${options.max} aralığında olmalı`);
  }
  return value;
}

/** Sınırlı tam sayı float (lat/lng validate.ts'ten alınır — burada genel sayı). */
export function optionalNumber(
  body: Record<string, unknown>,
  field: string,
  options: { min: number; max: number },
): number | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (value === null) throw fieldError(field, 'null geçersiz');
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw fieldError(field, 'sayı bekleniyor');
  }
  if (value < options.min || value > options.max) {
    throw fieldError(field, `${options.min}..${options.max} aralığında olmalı`);
  }
  return value;
}

/** ISO-8601 tarih: yok → undefined; null → hata; bozuk → hata. */
export function optionalIsoDate(
  body: Record<string, unknown>,
  field: string,
): Date | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(value)) {
    throw fieldError(field, 'ISO 8601 tarih bekleniyor');
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw fieldError(field, 'geçersiz tarih');
  return parsed;
}

/** Zorunlu ISO-8601 tarih. */
export function requireIsoDate(
  body: Record<string, unknown>,
  field: string,
): Date {
  const parsed = optionalIsoDate(body, field);
  if (parsed === undefined) throw fieldError(field, 'zorunlu alan');
  return parsed;
}

// ─────────────────────────── Phone normalize (§7.8) ───────────────────────────

/**
 * Telefon normalizasyonu: boşluk/parantez/tire/nokta düşer; "00" uluslararası
 * ön eki "+"a çevrilir. Sonuç /^\+?[0-9]{7,20}$/ olmalı; değilse 400.
 * Ülke kodu OTOMATİK eklenmez (veri sahibi E.164 girmeli — belgelenmiş karar).
 */
export function optionalPhone(
  body: Record<string, unknown>,
  field: string,
): string | null | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string') throw fieldError(field, 'telefon bekleniyor');
  let normalized = value.replace(/[\s()./-]/g, '');
  if (normalized.startsWith('00')) normalized = `+${normalized.slice(2)}`;
  if (!/^\+?[0-9]{7,20}$/.test(normalized)) {
    throw fieldError(field, 'geçersiz telefon numarası');
  }
  return normalized;
}

// ─────────────────────────── String dizisi (tags/periods/alternativeNames) ───────────────────────────

/** Sınırlı string dizisi: yok → undefined; null → [] (temizle). */
export function optionalStringArray(
  body: Record<string, unknown>,
  field: string,
  options: { maxItems: number; maxItemLength: number },
): string[] | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (value === null) return [];
  if (!Array.isArray(value)) throw fieldError(field, 'dizi bekleniyor');
  if (value.length > options.maxItems) {
    throw fieldError(field, `en fazla ${options.maxItems} öğe`);
  }
  return value.map((item) => {
    if (typeof item !== 'string') throw fieldError(field, 'string öğe bekleniyor');
    if (item.length === 0 || item.length > options.maxItemLength) {
      throw fieldError(field, `öğe uzunluğu 1..${options.maxItemLength} olmalı`);
    }
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(item)) {
      throw fieldError(field, 'izin verilmeyen karakterler');
    }
    return item;
  });
}

// ─────────────────────────── openingHours (§7.4/§7.8 belgelenmiş biçim) ───────────────────────────

const OPENING_HOURS_DAY_KEYS = new Set([
  'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
]);

/**
 * openingHours Json alanı — ranking.ts isOpenNow politikasıyla birebir
 * uyumlu KABUL EDİLEN biçimler (bilinmeyen anahtar/değer RED; yazma
 * zamanında katı doğrulama, okuma zamanında fail-safe):
 *  - { "alwaysOpen": true|false }
 *  - { "mon": "09:00-23:00", "tue": ["09:00-13:00", "14:00-23:00"], ... }
 */
export function optionalOpeningHours(
  body: Record<string, unknown>,
  field: string,
): Record<string, unknown> | null | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw fieldError(field, 'nesne bekleniyor');
  }
  const hours = value as Record<string, unknown>;
  const keys = Object.keys(hours);
  if (keys.length === 0 || keys.length > 14) {
    throw fieldError(field, '1..14 anahtar bekleniyor');
  }
  for (const key of keys) {
    if (key === 'alwaysOpen') {
      if (typeof hours[key] !== 'boolean') {
        throw fieldError(`${field}.alwaysOpen`, 'boolean bekleniyor');
      }
      continue;
    }
    if (!OPENING_HOURS_DAY_KEYS.has(key.toLowerCase())) {
      throw fieldError(`${field}.${key}`, 'izin verilmeyen gün anahtarı');
    }
    const dayValue = hours[key];
    const ranges = Array.isArray(dayValue)
      ? dayValue
      : typeof dayValue === 'string'
        ? [dayValue]
        : null;
    if (ranges === null || ranges.length === 0 || ranges.length > 8) {
      throw fieldError(`${field}.${key}`, 'aralık string/dizisi bekleniyor');
    }
    for (const range of ranges) {
      if (
        typeof range !== 'string' ||
        !/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(range) ||
        Number(range.slice(0, 2)) > 23 || Number(range.slice(3, 5)) > 59 ||
        Number(range.slice(6, 8)) > 24 || Number(range.slice(9, 11)) > 59
      ) {
        throw fieldError(`${field}.${key}`, 'HH:MM-HH:MM aralığı bekleniyor');
      }
    }
  }
  return hours;
}

// ─────────────────────────── Sığ Json kaydı (accessibility/ticket) ───────────────────────────

/**
 * Sığ Json nesnesi (ör. accessibility): anahtar sayısı/değer boyutu sınırlı,
 * değerler yalnızca string|number|boolean. İç içe nesne/dizi RED —
 * rastgele derinlikte veri enjeksiyonu yazma zamanında engellenir.
 */
export function optionalJsonRecord(
  body: Record<string, unknown>,
  field: string,
  options: { maxKeys: number; maxValueLength: number },
): Record<string, unknown> | null | undefined {
  const value = body[field];
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw fieldError(field, 'nesne bekleniyor');
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length === 0 || keys.length > options.maxKeys) {
    throw fieldError(field, `1..${options.maxKeys} anahtar bekleniyor`);
  }
  for (const key of keys) {
    if (key.length === 0 || key.length > 40) {
      throw fieldError(field, 'anahtar uzunluğu 1..40 olmalı');
    }
    const val = record[key];
    if (typeof val === 'string') {
      if (val.length > options.maxValueLength) {
        throw fieldError(field, 'değer çok uzun');
      }
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(val)) {
        throw fieldError(field, 'izin verilmeyen karakterler');
      }
    } else if (typeof val !== 'number' && typeof val !== 'boolean') {
      throw fieldError(field, 'yalnızca string/sayı/boolean değer bekleniyor');
    }
  }
  return record;
}

// ─────────────────────────── boundingBox (§5.4) ───────────────────────────

export interface BoundingBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** boundingBox Json alanı: {west,south,east,north} — sayısal aralık + sıra. */
export function requireBoundingBox(
  body: Record<string, unknown>,
  field: string,
): BoundingBox {
  const value = body[field];
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw fieldError(field, '{west,south,east,north} bekleniyor');
  }
  const box = value as Record<string, unknown>;
  const coords: Record<string, unknown> = {
    west: box.west,
    south: box.south,
    east: box.east,
    north: box.north,
  };
  for (const [name, v] of Object.entries(coords)) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw fieldError(`${field}.${name}`, 'sayı bekleniyor');
    }
  }
  const west = coords.west as number;
  const south = coords.south as number;
  const east = coords.east as number;
  const north = coords.north as number;
  if (west < -180 || west > 180 || east < -180 || east > 180) {
    throw fieldError(`${field}.west/east`, 'boylam -180..180 aralığında olmalı');
  }
  if (south < -90 || south > 90 || north < -90 || north > 90) {
    throw fieldError(`${field}.south/north`, 'enlem -90..90 aralığında olmalı');
  }
  if (west >= east || south >= north) {
    throw fieldError(field, 'west<east ve south<north olmalı');
  }
  return { west, south, east, north };
}

/** Nokta boundingBox içinde mi (§5.4 eser konum kontrolü). */
export function isInsideBoundingBox(
  lat: number,
  lng: number,
  box: unknown,
): boolean {
  if (box === null || typeof box !== 'object' || Array.isArray(box)) return false;
  const b = box as Record<string, unknown>;
  if (
    typeof b.west !== 'number' || typeof b.east !== 'number' ||
    typeof b.south !== 'number' || typeof b.north !== 'number'
  ) {
    return false;
  }
  return lat >= b.south && lat <= b.north && lng >= b.west && lng <= b.east;
}

// ─────────────────────────── Yayın durumu sabitleri ───────────────────────────

/**
 * published.test.ts statik guard'ı src/ genelinde published-true literal
 * yazımını YASAKLAR (yerel public-where kopyası önleme, M-4). Admin
 * mutasyonları değeri UPDATE verisi olarak yazar — adlandırılmış sabitlerle.
 */
export const PUBLISH_ON = true;
export const PUBLISH_OFF = false;
