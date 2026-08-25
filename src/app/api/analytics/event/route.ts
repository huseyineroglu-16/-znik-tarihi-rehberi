import { ApiError } from '@/lib/api-security/safeError';
import {
  findPiiKeyNames,
  rejectUnknownFields,
  validateCitySlug,
  validateEnumValue,
  validateLangParam,
  validateUuid,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import {
  ANALYTICS_EVENT_NAMES,
  SPONSOR_EVENT_NAMES,
  SPONSOR_PAYLOAD_FIELDS,
} from '@/lib/api/analytics-events';
import { prisma } from '@/lib/db/prisma';
import type { Prisma } from '@prisma/client';

/**
 * POST /api/analytics/event (spec §8.3, §12.11, §16.4) — analytics event.
 *
 * Güvenlik:
 *  - Event adı server-side WHITELIST (§12.11 sponsor eventleri dahil;
 *    whitelist: src/lib/api/analytics-events.ts).
 *  - Payload şema validation (boyut/derinlik/tip sınırları).
 *  - PII YASAK (§12.11/§16.4): email/telefon/ad/kullanıcı adı/hassas konum
 *    anahtar ADLARI reddedilir (iç içe dahil).
 *  - Rate limit: anonymousId + IP (§8.5, §16.4).
 *  - anonymousId pseudonymous UUID (§16.4).
 */

const PAYLOAD_MAX_KEYS = 32;
const PAYLOAD_MAX_DEPTH = 3;
const PAYLOAD_STRING_MAX = 500;
const PAYLOAD_ARRAY_MAX = 50;

function validatePayloadShape(
  value: unknown,
  field: string,
  depth: number,
): void {
  if (depth > PAYLOAD_MAX_DEPTH) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field, reason: 'çok derin iç içe yapı' }] },
    });
  }
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'string' && value.length > PAYLOAD_STRING_MAX) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field, reason: 'çok uzun değer' }] },
      });
    }
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > PAYLOAD_ARRAY_MAX) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field, reason: 'çok fazla eleman' }] },
      });
    }
    value.forEach((item, i) => validatePayloadShape(item, `${field}[${i}]`, depth + 1));
    return;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > PAYLOAD_MAX_KEYS) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field, reason: 'çok fazla anahtar' }] },
    });
  }
  for (const [key, child] of entries) {
    if (key.length > 64) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field, reason: 'çok uzun anahtar' }] },
      });
    }
    validatePayloadShape(child, `${field}.${key}`, depth + 1);
  }
}

export const POST = withApiHandler(
  { rateLimit: 'analyticsEvent', methods: ['POST'], maxBodyBytes: 8 * 1024 },
  async ({ body }) => {
    if (!body) {
      throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    }
    rejectUnknownFields(body, ['anonymousId', 'event', 'payload', 'citySlug', 'lang']);

    const anonymousId = validateUuid(body.anonymousId, 'anonymousId');
    const eventName = validateEnumValue(body.event, 'event', ANALYTICS_EVENT_NAMES);

    let payload: Record<string, unknown> | undefined;
    if (body.payload !== undefined && body.payload !== null) {
      if (typeof body.payload !== 'object' || Array.isArray(body.payload)) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: 'payload', reason: 'nesne bekleniyor' }] },
        });
      }
      // PII anahtar adları (iç içe dahil) reddedilir — değerden bağımsız.
      const piiKeys = findPiiKeyNames(body.payload);
      if (piiKeys.length > 0) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: {
            fields: piiKeys.map((field) => ({ field, reason: 'izin verilmeyen alan' })),
          },
        });
      }
      // Sponsor eventleri: payload alanları §12.11 whitelist'ine bağlı.
      if ((SPONSOR_EVENT_NAMES as readonly string[]).includes(eventName)) {
        const allowed = new Set<string>(SPONSOR_PAYLOAD_FIELDS);
        const unknown = Object.keys(body.payload as Record<string, unknown>).filter(
          (k) => !allowed.has(k),
        );
        if (unknown.length > 0) {
          throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
            details: { fields: unknown.map((field) => ({ field, reason: 'bilinmeyen alan' })) },
          });
        }
      }
      validatePayloadShape(body.payload, 'payload', 0);
      payload = body.payload as Record<string, unknown>;
    }

    let cityId: string | undefined;
    if (body.citySlug !== undefined) {
      // Slug doğrulaması + published şehir çözümlemesi (varlık sızdırmaz;
      // çözümlenemezse event yine kaydedilir, cityId boş kalır).
      const city = await findPublishedCityBySlug(validateCitySlug(body.citySlug));
      cityId = city?.id;
    }
    if (body.lang !== undefined) {
      validateLangParam(body.lang);
    }

    await prisma.analyticsEvent.create({
      data: {
        anonymousId,
        eventName,
        cityId,
        lang: typeof body.lang === 'string' ? body.lang : undefined,
        ...(payload ? { payload: payload as Prisma.InputJsonValue } : {}),
      },
    });

    return Response.json({ ok: true }, { status: 202 });
  },
);
