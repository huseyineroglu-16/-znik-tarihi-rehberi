import { isLanguageCode } from '@/lib/i18n/languages';
import type { LanguageCode } from '@/lib/providers/types';
import { isValidCitySlug, isValidRouteSlug, isValidSlugFormat } from '@/lib/seo/slugs';
import { ApiError } from './safeError';

/**
 * Kanonik server-side girdi doğrulama yardımcıları (spec §8.5).
 *
 * Sahiplik: api-security primitiflerinin uygulama sahibi backend-api.
 * Slug ve dil doğrulaması KANONİK sahiplerinden yeniden kullanılır
 * (seo/slugs, i18n/languages) — kopya/fork YOK (AGENTS.md §4).
 *
 * Politika: bilinmeyen alanlar REDDEDİLİR (reject, ignore değil) —
 * mass-assignment ve şema sürprizi önleme (fail-closed).
 */

// ─────────────────────────── String ───────────────────────────

export function validateBoundedString(
  value: unknown,
  field: string,
  options: { min?: number; max: number; pattern?: RegExp },
): string {
  if (typeof value !== 'string') {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
      details: { fields: [{ field, reason: 'string bekleniyor' }] },
    });
  }
  const min = options.min ?? 0;
  if (value.length < min || value.length > options.max) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
      details: {
        fields: [{ field, reason: `uzunluk ${min}..${options.max} olmalı` }],
      },
    });
  }
  if (options.pattern && !options.pattern.test(value)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
      details: { fields: [{ field, reason: 'izin verilmeyen biçim' }] },
    });
  }
  return value;
}

// ─────────────────────────── Enum whitelist ───────────────────────────

export function validateEnumValue<T extends string>(
  value: unknown,
  field: string,
  allowed: ReadonlySet<T> | readonly T[],
): T {
  const set = allowed instanceof Set ? allowed : new Set(allowed);
  if (typeof value !== 'string' || !set.has(value as T)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
      details: { fields: [{ field, reason: 'izin verilmeyen değer' }] },
    });
  }
  return value as T;
}

// ─────────────────────────── Star Rating ───────────────────────────

/**
 * Star rating score validation: must be integer 1–5.
 */
export function validateRatingScore(value: unknown, field = 'score'): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 5) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
      details: { fields: [{ field, reason: '1..5 aralığında tam sayı olmalı' }] },
    });
  }
  return value;
}

// ─────────────────────────── Sayısal ───────────────────────────

function toFiniteNumber(value: unknown, field: string): number {
  // Number("1e3") gibi girdiler kabul edilmez; katı ondalık biçim şartı
  // regex enjeksiyon yüzeyini de kapatır (Prisma parametreli olsa da
  // erken reddin maliyeti düşüktür).
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value)) {
    return Number(value);
  }
  throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
    details: { fields: [{ field, reason: 'sayı bekleniyor' }] },
  });
}

export function validateLatitude(value: unknown, field = 'lat'): number {
  const n = toFiniteNumber(value, field);
  if (!Number.isFinite(n) || n < -90 || n > 90) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
      details: { fields: [{ field, reason: 'enlem -90..90 aralığında olmalı' }] },
    });
  }
  return n;
}

export function validateLongitude(value: unknown, field = 'lng'): number {
  const n = toFiniteNumber(value, field);
  if (!Number.isFinite(n) || n < -180 || n > 180) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
      details: { fields: [{ field, reason: 'boylam -180..180 aralığında olmalı' }] },
    });
  }
  return n;
}

/** bbox formatı: `west,south,east,north` (spec §8.5). */
export interface Bbox {
  west: number;
  south: number;
  east: number;
  north: number;
}

export function validateBbox(raw: unknown): Bbox {
  if (typeof raw !== 'string') {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
      details: { fields: [{ field: 'bbox', reason: 'bbox=west,south,east,north bekleniyor' }] },
    });
  }
  const parts = raw.split(',');
  if (parts.length !== 4) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
      details: { fields: [{ field: 'bbox', reason: '4 bileşen bekleniyor' }] },
    });
  }
  const west = validateLongitude(parts[0], 'bbox.west');
  const south = validateLatitude(parts[1], 'bbox.south');
  const east = validateLongitude(parts[2], 'bbox.east');
  const north = validateLatitude(parts[3], 'bbox.north');
  if (west >= east || south >= north) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
      details: { fields: [{ field: 'bbox', reason: 'west<east ve south<north olmalı' }] },
    });
  }
  return { west, south, east, north };
}

/** Radius (metre): pozitif, üst sınırı 50 km (§8.5 range kontrolü). */
export function validateRadiusMeters(value: unknown, maxMeters = 50_000): number {
  const n = toFiniteNumber(value, 'radius');
  if (!Number.isFinite(n) || n <= 0 || n > maxMeters) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
      details: { fields: [{ field: 'radius', reason: `0 < radius ≤ ${maxMeters} metre olmalı` }] },
    });
  }
  return n;
}

/** Harita zoom seviyesi: 0..22 tam sayı. */
export function validateZoom(value: unknown): number {
  const n = toFiniteNumber(value, 'zoom');
  if (!Number.isInteger(n) || n < 0 || n > 22) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
      details: { fields: [{ field: 'zoom', reason: 'zoom 0..22 tam sayı olmalı' }] },
    });
  }
  return n;
}

// ─────────────────────────── Pagination (§8.1, §8.5) ───────────────────────────

export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 20;

export interface Pagination {
  page: number;
  pageSize: number;
}

function toPositiveInt(value: unknown, field: string): number {
  const n = toFiniteNumber(value, field);
  if (!Number.isInteger(n) || n <= 0) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
      details: { fields: [{ field, reason: 'pozitif tam sayı olmalı' }] },
    });
  }
  return n;
}

/**
 * page/pageSize doğrulaması: pozitif tam sayı; pageSize > 100 CLAMP
 * edilir (spec §8.1 "maksimum 100 ile sınırlandırılır", §21.3 clamp kabul).
 */
export function validatePagination(
  searchParams: URLSearchParams,
): Pagination {
  const page = searchParams.has('page')
    ? toPositiveInt(searchParams.get('page'), 'page')
    : 1;
  const pageSize = searchParams.has('pageSize')
    ? Math.min(
        toPositiveInt(searchParams.get('pageSize'), 'pageSize'),
        MAX_PAGE_SIZE,
      )
    : DEFAULT_PAGE_SIZE;
  return { page, pageSize };
}

// ─────────────────────────── Dil (§8.5) ───────────────────────────

/**
 * `?lang=` katı doğrulaması: kanonik whitelist dışı değer REDDEDİLİR
 * (spec §21.3 "Invalid lang reject edilir"; resolveLanguageCode'nun
 * fallback davranışı burada GEÇERLİ DEĞİLDİR — API sözleşmesi reject).
 */
export function validateLangParam(value: unknown): LanguageCode {
  if (!isLanguageCode(value)) {
    throw new ApiError('INVALID_LANGUAGE', 'Desteklenmeyen dil.', {
      details: { fields: [{ field: 'lang', reason: 'izin verilmeyen dil kodu' }] },
    });
  }
  return value;
}

// ─────────────────────────── Slug (kanonik: seo/slugs) ───────────────────────────

export function validateCitySlug(value: unknown): string {
  if (typeof value !== 'string' || !isValidCitySlug(value)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz şehir tanımlayıcısı.', {
      details: { fields: [{ field: 'citySlug', reason: 'geçersiz slug biçimi' }] },
    });
  }
  return value;
}

export function validateRouteSlug(value: unknown): string {
  if (typeof value !== 'string' || !isValidRouteSlug(value)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz rota tanımlayıcısı.', {
      details: { fields: [{ field: 'routeSlug', reason: 'geçersiz slug biçimi' }] },
    });
  }
  return value;
}

export function validateContentSlug(value: unknown, field: string): string {
  if (typeof value !== 'string' || !isValidSlugFormat(value)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz tanımlayıcı.', {
      details: { fields: [{ field, reason: 'geçersiz slug biçimi' }] },
    });
  }
  return value;
}

// ─────────────────────────── UUID (anonymousId, §7.11) ───────────────────────────

const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function validateUuid(value: unknown, field: string): string {
  if (!isUuid(value)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field, reason: 'UUID biçimi bekleniyor' }] },
    });
  }
  return value.toLowerCase();
}

// ─────────────────────────── DB entity id (Prisma cuid() + UUID) ───────────────────────────

/**
 * Prisma `cuid()` v1 biçimi: 'c' + 24 base36 karakter (toplam 25).
 * Şemadaki tüm entity id'leri bu varsayılanı kullanır (prisma/schema.prisma).
 */
const CUID_V1_PATTERN = /^c[0-9a-z]{24}$/;

/**
 * DB entity id doğrulaması: UUID veya CUID v1 KABUL edilir.
 *
 * Neden iki biçim: şema `@default(cuid())` üretir; ancak bazı kayıtlar
 * (ör. dev/seed ortamında SQL ile eklenen şehir) UUID taşıyabilir. Yalnızca
 * UUID kabul eden `validateUuid` bu satırları ve Prisma'nın ürettiği TÜM
 * kayıtları reddeder → admin entity akışları (site/model/moderasyon) 400
 * alır. Client-generated `anonymousId` (§7.11) bilinçli olarak burada
 * DEĞİLDİR — o sözleşme yalnızca UUID'dir ve `validateUuid` ile kalır.
 */
export function isValidDbId(value: unknown): value is string {
  return typeof value === 'string' && (UUID_PATTERN.test(value) || CUID_V1_PATTERN.test(value));
}

export function validateDbId(value: unknown, field: string): string {
  if (!isValidDbId(value)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field, reason: 'tanımlayıcı (id) biçimi bekleniyor' }] },
    });
  }
  // UUID ise canonical lowercase; CUID zaten lowercase.
  return UUID_PATTERN.test(value) ? value.toLowerCase() : value;
}

// ─────────────────────────── Bilinmeyen alan politikası ───────────────────────────

/**
 * Bilinmeyen top-level alanları REDDEDER (spec §8.5).
 * Küçük harf duyarsız eşleşme ile PII anahtar adlarını da ayrıca reddeder.
 */
export function rejectUnknownFields(
  body: Record<string, unknown>,
  allowedFields: readonly string[],
  options?: { alsoRejectKeyNames?: ReadonlySet<string> },
): void {
  const allowed = new Set(allowedFields);
  const unknown: string[] = [];
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) unknown.push(key);
  }
  if (unknown.length > 0) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: {
        fields: unknown.map((field) => ({ field, reason: 'bilinmeyen alan' })),
      },
    });
  }
  if (options?.alsoRejectKeyNames) {
    const pii = Object.keys(body).filter((k) =>
      options.alsoRejectKeyNames!.has(k.toLowerCase()),
    );
    if (pii.length > 0) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: {
          fields: pii.map((field) => ({ field, reason: 'izin verilmeyen alan' })),
        },
      });
    }
  }
}

/**
 * PII anahtar adı reddi — analytics/progress yüzeyleri için (§12.11, §16.4).
 * Anahtar ADLARI reddedilir; değer ne olursa olsun.
 */
export const PII_KEY_NAMES: ReadonlySet<string> = new Set([
  'email',
  'emailaddress',
  'mail',
  'phone',
  'phonenumber',
  'tel',
  'telephone',
  'username',
  'user',
  'usernameid',
  'name',
  'firstname',
  'lastname',
  'fullname',
  'surname',
  'address',
  'streetaddress',
  'ip',
  'ipaddress',
  'devicename',
  'preciselocation',
  'location',
  'latitude',
  'longitude',
  'lat',
  'lng',
  'lon',
]);

/** Bir objenin (iç içe dahil, sınırlı derinlik) PII anahtar adı taşıyıp taşımadığı. */
export function findPiiKeyNames(
  value: unknown,
  depth = 0,
): string[] {
  if (depth > 4 || value === null || typeof value !== 'object') return [];
  const hits: string[] = [];
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 50)) hits.push(...findPiiKeyNames(item, depth + 1));
    return hits;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (PII_KEY_NAMES.has(key.toLowerCase())) hits.push(key);
    hits.push(...findPiiKeyNames(child, depth + 1));
  }
  return hits;
}
