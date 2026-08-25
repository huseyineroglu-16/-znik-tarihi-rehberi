import { ApiError } from '@/lib/api-security/safeError';
import {
  findPiiKeyNames,
  rejectUnknownFields,
  validateBoundedString,
  validateCitySlug,
  validateContentSlug,
  validateUuid,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { publishedSitesWhere } from '@/lib/db/published';
import { prisma } from '@/lib/db/prisma';

/**
 * POST /api/progress (spec §8.3, §7.11) — anonim kullanıcı progress kaydı.
 *
 * Güvenlik:
 *  - anonymousId UUID zorunlu (§7.11 — e-posta/cihaz kimliği içermez).
 *  - Rate limit: anonymousId + IP (§8.5).
 *  - Bilinmeyen alanlar RED (§8.5); favorites/settings şema validate.
 *  - PII YOK (§7.11/§16.4): PII anahtar adları (email/phone/name/lat/...)
 *    favorites/settings içinde de reddedilir.
 *  - Konum saklanmaz (§7.11); city/site referansları yalnızca PUBLISHED
 *    içerikten slug ile çözülür (draft varlık sızdırılmaz).
 */

const PROGRESS_ALLOWED_FIELDS = [
  'anonymousId',
  'citySlug',
  'siteSlug',
  'visited',
  'visitedAt',
  'source',
  'favorites',
  'settings',
] as const;

const SOURCE_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FAVORITES_MAX_ITEMS = 200;
const SETTINGS_MAX_KEYS = 20;
const NESTED_VALUE_MAX_LENGTH = 500;

function validateIsoDate(value: unknown, field: string): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(value)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field, reason: 'ISO-8601 tarih bekleniyor' }] },
    });
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.getTime() > Date.now() + 60_000) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field, reason: 'geçersiz veya gelecek tarih' }] },
    });
  }
  return date;
}

/** favorites: { siteSlugs?: string[], placeSlugs?: string[], routeSlugs?: string[] } */
function validateFavorites(value: unknown): Record<string, string[]> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field: 'favorites', reason: 'nesne bekleniyor' }] },
    });
  }
  const allowed = new Set(['siteSlugs', 'placeSlugs', 'routeSlugs']);
  const pii = findPiiKeyNames(value);
  if (pii.length > 0) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field: 'favorites', reason: 'izin verilmeyen alan' }] },
    });
  }
  const result: Record<string, string[]> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (!allowed.has(key)) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: `favorites.${key}`, reason: 'bilinmeyen alan' }] },
      });
    }
    if (!Array.isArray(val) || val.length > FAVORITES_MAX_ITEMS) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: {
          fields: [{ field: `favorites.${key}`, reason: `liste (≤ ${FAVORITES_MAX_ITEMS}) bekleniyor` }],
        },
      });
    }
    result[key] = val.map((item, i) =>
      validateBoundedString(item, `favorites.${key}[${i}]`, {
        min: 1,
        max: 100,
        pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      }),
    );
  }
  return result;
}

/** settings: düz anahtar-değer (string/number/boolean); PII anahtar adları RED. */
function validateSettings(value: unknown): Record<string, string | number | boolean> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field: 'settings', reason: 'nesne bekleniyor' }] },
    });
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > SETTINGS_MAX_KEYS) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: {
        fields: [{ field: 'settings', reason: `en fazla ${SETTINGS_MAX_KEYS} anahtar` }],
      },
    });
  }
  const pii = findPiiKeyNames(value);
  if (pii.length > 0) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field: 'settings', reason: 'izin verilmeyen alan' }] },
    });
  }
  const result: Record<string, string | number | boolean> = {};
  for (const [key, val] of entries) {
    validateBoundedString(key, 'settings anahtarı', { min: 1, max: 64 });
    if (typeof val === 'string') {
      if (val.length > NESTED_VALUE_MAX_LENGTH) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: `settings.${key}`, reason: 'çok uzun' }] },
        });
      }
      result[key] = val;
    } else if (typeof val === 'number') {
      if (!Number.isFinite(val)) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: `settings.${key}`, reason: 'sonlu sayı bekleniyor' }] },
        });
      }
      result[key] = val;
    } else if (typeof val === 'boolean') {
      result[key] = val;
    } else {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: {
          fields: [{ field: `settings.${key}`, reason: 'string/sayı/boolean bekleniyor' }],
        },
      });
    }
  }
  return result;
}

export const POST = withApiHandler(
  { rateLimit: 'progress', methods: ['POST'], maxBodyBytes: 8 * 1024 },
  async ({ body }) => {
    if (!body) {
      throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    }
    rejectUnknownFields(body, PROGRESS_ALLOWED_FIELDS);

    const anonymousId = validateUuid(body.anonymousId, 'anonymousId');

    // Opsiyonel published referanslar (slug → id; draft sızdırılmaz).
    let cityId: string | undefined;
    if (body.citySlug !== undefined) {
      const city = await findPublishedCityBySlug(
        validateCitySlug(body.citySlug),
      );
      if (!city) {
        throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
      }
      cityId = city.id;
    }
    let siteId: string | undefined;
    if (body.siteSlug !== undefined) {
      if (!cityId) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: 'siteSlug', reason: 'citySlug gereklidir' }] },
        });
      }
      const siteSlug = validateContentSlug(body.siteSlug, 'siteSlug');
      const site = await prisma.site.findFirst({
        where: publishedSitesWhere(cityId, { slug: siteSlug }),
        select: { id: true },
      });
      if (!site) {
        throw new ApiError('NOT_FOUND', 'Eser bulunamadı.');
      }
      siteId = site.id;
    }

    const visited = body.visited === undefined ? true : body.visited;
    if (typeof visited !== 'boolean') {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: 'visited', reason: 'boolean bekleniyor' }] },
      });
    }
    const visitedAt = body.visitedAt !== undefined ? validateIsoDate(body.visitedAt, 'visitedAt') : undefined;
    const source =
      body.source !== undefined
        ? validateBoundedString(body.source, 'source', {
            min: 1,
            max: 50,
            pattern: SOURCE_PATTERN,
          })
        : undefined;

    const favorites = validateFavorites(body.favorites);
    const settings = validateSettings(body.settings);

    await prisma.userProgress.create({
      data: {
        anonymousId,
        cityId,
        siteId,
        visited,
        visitedAt,
        source,
        ...(Object.keys(favorites).length > 0 ? { favorites } : {}),
        ...(Object.keys(settings).length > 0 ? { settings } : {}),
      },
    });

    return Response.json({ ok: true }, { status: 201 });
  },
);
