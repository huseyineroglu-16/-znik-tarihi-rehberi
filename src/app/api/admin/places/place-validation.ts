import { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/api-security/safeError';
import { validateEnumValue } from '@/lib/api-security/validate';
import { isValidSlugFormat } from '@/lib/seo/slugs';
import { PLACE_CATEGORIES } from '@/lib/sponsors/ranking';
import type { Translations } from '@/lib/i18n/translations';
import {
  optionalBoolean,
  optionalBoundedString,
  optionalHttpUrl,
  optionalHttpUrlArray,
  optionalJsonRecord,
  optionalNumber,
  optionalOpeningHours,
  optionalPhone,
  optionalStringArray,
  optionalTranslations,
  requireBoundedString,
  requireTranslations,
  sanitizeTranslations,
} from '../__shared__/json-fields';

/**
 * Mekan (Place) gövde doğrulaması — TEK kaynak (spec §8.5, §7.8, §12.2).
 *
 * Sahiplik: backend-api (admin CRUD uygulaması). places/route.ts (POST)
 * ve places/[id]/route.ts (PATCH) bu modülü PAYLAŞIR — alan kurallarının
 * kopyası/fork'u YARATILMAZ (AGENTS.md §4). Kanonik primitifler
 * çağrılır: translations (i18n-content-security), URL şema whitelist
 * (seo/safe-external-url), kategori whitelist (sponsors/ranking §12.2).
 *
 * Mod semantiği:
 *  - 'create': slug/name/category/lat/lng ZORUNLU; boolean alanlar false
 *    varsayılanına düşer (POST sözleşmesiyle birebir).
 *  - 'update': her alan opsiyonel; verilmeyen alan DOKUNULMAZ; null
 *    nullable alanı TEMİZLER (json-fields PATCH semantiği).
 */

/** POST kabul edilen alanlar (cityId dahil — create şehir seçer). */
export const PLACE_CREATE_ALLOWED_FIELDS = [
  'cityId',
  'slug',
  'name',
  'category',
  'tags',
  'description',
  'lat',
  'lng',
  'address',
  'phone',
  'website',
  'menuUrl',
  'instagram',
  'priceLevel',
  'openingHours',
  'images',
  'accessibility',
  'familyFriendly',
  'outdoor',
  'indoor',
  'toilet',
  'parking',
  'published',
] as const;

/** PATCH kabul edilen alanlar (cityId YOK — mekan şehir değiştirmez). */
export const PLACE_PATCH_ALLOWED_FIELDS: readonly string[] =
  PLACE_CREATE_ALLOWED_FIELDS.filter((field) => field !== 'cityId');

/** Doğrulanmış gövde değerleri (update: hepsi opsiyonel). */
export interface PlaceBodyValues {
  slug?: string;
  name?: Translations;
  category?: string;
  tags?: string[];
  description?: Translations | null;
  lat?: number;
  lng?: number;
  address?: string | null;
  phone?: string | null;
  website?: string | null;
  menuUrl?: string | null;
  instagram?: string | null;
  priceLevel?: string | null;
  openingHours?: Record<string, unknown> | null;
  images?: string[];
  accessibility?: Record<string, unknown> | null;
  familyFriendly?: boolean;
  outdoor?: boolean;
  indoor?: boolean;
  toilet?: boolean;
  parking?: boolean;
  published?: boolean;
}

/** Create modunda zorunlu alanlar garantidir. */
export type RequiredPlaceBodyValues = PlaceBodyValues & {
  slug: string;
  name: Translations;
  category: string;
  lat: number;
  lng: number;
};

function invalidSlugError(field: string): ApiError {
  return new ApiError('VALIDATION_ERROR', 'Geçersiz mekan tanımlayıcısı.', {
    details: { fields: [{ field, reason: 'geçersiz slug biçimi' }] },
  });
}

function requiredFieldError(field: string): ApiError {
  return new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
    details: { fields: [{ field, reason: 'zorunlu alan' }] },
  });
}

/**
 * Mekan gövdesini doğrular. Bilinmeyen alanlar önceden
 * rejectUnknownFields ile reddedilmiş olmalıdır (çağıran route).
 * Create modunda zorunlu alanlar (slug/name/category/lat/lng) tipte
 * garantidir — değerler yoksa fırlatılır.
 */
export function parsePlaceBody(
  body: Record<string, unknown>,
  mode: 'create',
): RequiredPlaceBodyValues;
export function parsePlaceBody(
  body: Record<string, unknown>,
  mode: 'update',
): PlaceBodyValues;
export function parsePlaceBody(
  body: Record<string, unknown>,
  mode: 'create' | 'update',
): PlaceBodyValues {
  const values: PlaceBodyValues = {};

  // ---- slug (create: zorunlu; update: değişmediyse dokunma) ----
  if (mode === 'create') {
    const slug = requireBoundedString(body, 'slug', { max: 100 });
    if (!isValidSlugFormat(slug)) throw invalidSlugError('slug');
    values.slug = slug;
  } else if (body.slug !== undefined) {
    const slug = optionalBoundedString(body, 'slug', { max: 100 });
    if (slug === null || slug === undefined || !isValidSlugFormat(slug)) {
      throw invalidSlugError('slug');
    }
    values.slug = slug;
  }

  // ---- name (create: zorunlu; update: null TEMİZLENEMEZ) ----
  if (mode === 'create') {
    values.name = sanitizeTranslations(requireTranslations(body, 'name'));
  } else {
    const name = optionalTranslations(body, 'name');
    if (name === null) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: 'name', reason: 'zorunlu alan temizlenemez' }] },
      });
    }
    if (name !== undefined) values.name = name;
  }

  // ---- category (§12.2 whitelist — ranking.ts PLACE_CATEGORIES TEK kaynak) ----
  if (mode === 'create') {
    values.category = validateEnumValue(body.category, 'category', PLACE_CATEGORIES);
  } else if (body.category !== undefined) {
    values.category = validateEnumValue(body.category, 'category', PLACE_CATEGORIES);
  }

  // ---- konum (WGS84 aralık; update'te null geçersiz) ----
  const lat = optionalNumber(body, 'lat', { min: -90, max: 90 });
  if (lat !== undefined) values.lat = lat;
  const lng = optionalNumber(body, 'lng', { min: -180, max: 180 });
  if (lng !== undefined) values.lng = lng;

  // ---- opsiyonel içerik alanları (null → temizle) ----
  const tags = optionalStringArray(body, 'tags', { maxItems: 20, maxItemLength: 50 });
  if (tags !== undefined) values.tags = tags;

  const description = optionalTranslations(body, 'description');
  if (description !== undefined) values.description = description;

  const address = optionalBoundedString(body, 'address', { max: 300 });
  if (address !== undefined) values.address = address;

  const phone = optionalPhone(body, 'phone');
  if (phone !== undefined) values.phone = phone;

  const website = optionalHttpUrl(body, 'website');
  if (website !== undefined) values.website = website;

  const menuUrl = optionalHttpUrl(body, 'menuUrl');
  if (menuUrl !== undefined) values.menuUrl = menuUrl;

  const instagram = optionalHttpUrl(body, 'instagram');
  if (instagram !== undefined) values.instagram = instagram;

  const priceLevel = optionalBoundedString(body, 'priceLevel', { max: 10 });
  if (priceLevel !== undefined) values.priceLevel = priceLevel;

  const openingHours = optionalOpeningHours(body, 'openingHours');
  if (openingHours !== undefined) values.openingHours = openingHours;

  const images = optionalHttpUrlArray(body, 'images', { maxItems: 30 });
  if (images !== undefined) values.images = images;

  const accessibility = optionalJsonRecord(body, 'accessibility', {
    maxKeys: 20,
    maxValueLength: 200,
  });
  if (accessibility !== undefined) values.accessibility = accessibility;

  // ---- bayraklar (create: false varsayılan; update: verilirse yaz) ----
  const familyFriendly = optionalBoolean(body, 'familyFriendly');
  if (familyFriendly !== undefined) values.familyFriendly = familyFriendly;
  const outdoor = optionalBoolean(body, 'outdoor');
  if (outdoor !== undefined) values.outdoor = outdoor;
  const indoor = optionalBoolean(body, 'indoor');
  if (indoor !== undefined) values.indoor = indoor;
  const toilet = optionalBoolean(body, 'toilet');
  if (toilet !== undefined) values.toilet = toilet;
  const parking = optionalBoolean(body, 'parking');
  if (parking !== undefined) values.parking = parking;

  const published = optionalBoolean(body, 'published');
  if (published !== undefined) values.published = published;

  // ---- create: zorunlu alan garanti kontrolleri (fail-closed) ----
  if (mode === 'create') {
    if (values.lat === undefined) throw requiredFieldError('lat');
    if (values.lng === undefined) throw requiredFieldError('lng');
    return values as RequiredPlaceBodyValues;
  }

  return values;
}

/**
 * Doğrulanmış değerlerden Prisma data nesnesi üretir: yalnızca TANIMLI
 * alanlar yazılır (undefined → dokunma; null → nullable alanı temizle).
 * Create modunda `omitNulls: true` ile null değerler ATLANIR (sites POST
 * sözleşmesiyle birebir — olmayan alan "temizlenemez"; Prisma Json null
 * belirsizliğine de düşülmez). cityId/publishedAt/createdBy/updatedBy
 * çağıran route'a aittir.
 */
const NULLABLE_JSON_FIELDS = new Set(['description', 'openingHours', 'accessibility']);

export function placeDataFromValues(
  values: PlaceBodyValues,
  options: { omitNulls?: boolean } = {},
): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  const entries: Array<[string, unknown]> = [
    ['slug', values.slug],
    ['name', values.name],
    ['category', values.category],
    ['tags', values.tags],
    ['description', values.description],
    ['lat', values.lat],
    ['lng', values.lng],
    ['address', values.address],
    ['phone', values.phone],
    ['website', values.website],
    ['menuUrl', values.menuUrl],
    ['instagram', values.instagram],
    ['priceLevel', values.priceLevel],
    ['openingHours', values.openingHours],
    ['images', values.images],
    ['accessibility', values.accessibility],
    ['familyFriendly', values.familyFriendly],
    ['outdoor', values.outdoor],
    ['indoor', values.indoor],
    ['toilet', values.toilet],
    ['parking', values.parking],
    ['published', values.published],
  ];
  for (const [key, value] of entries) {
    if (value === undefined) continue;
    if (value === null && options.omitNulls) continue;
    data[key] = value === null && NULLABLE_JSON_FIELDS.has(key) ? Prisma.DbNull : value;
  }
  return data;
}
