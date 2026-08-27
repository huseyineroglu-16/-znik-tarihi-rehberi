import { ApiError } from '@/lib/api-security/safeError';
import {
  rejectUnknownFields,
  validateBoundedString,
  validateEnumValue,
  validateLatitude,
  validateLongitude,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { createLocalRoutingProvider } from '@/lib/providers/routing/local';
import {
  MapboxDirectionsError,
  createMapboxDirectionsRoutingProvider,
} from '@/lib/providers/routing/mapbox-directions';
import {
  MAX_ROUTE_STOPS,
  MIN_ROUTE_STOPS,
} from '@/lib/routing/optimize';
import { resolveRoutingProviderKind } from '@/lib/routing/provider-kind';
import {
  GEOMETRY_SIMPLIFY_TOLERANCE_M,
  MAX_ROUTE_GEOMETRY_POINTS,
  simplifyRouteLegGeometries,
} from '@/lib/routing/simplify';
import type { LatLng, RouteStopInput, TransportMode } from '@/lib/providers/types';

/**
 * POST /api/routes/optimize (spec §8.3 — ertelenen endpoint, Faz 6).
 *
 * Güvenlik:
 *  - Input validation (§8.5): durak sayısı 2..25 (§8.3 sınırı), lat/lng
 *    range kontrolü, transport whitelist (walking|car|bike — §7.10),
 *    bilinmeyen alanlar REDDEDİLİR, stop id uzunluk/biçim sınırı.
 *  - Rate limit: 'routeOptimize' (IP bazlı, config-driven).
 *  - Konum gizliliği (§16.2 + ADR-0010): koordinatlar YALNIZCA anlık
 *    optimizasyon için kullanılır — sunucuda SAKLANMAZ, DB/log/analytics'e
 *    YAZILMAZ, kimlik bağlanmaz. `ROUTING_PROVIDER=mapbox-directions`
 *    (default) iken koordinatlar anlık olarak Mapbox Directions'a iletilir
 *    (bilinçli, ADR ile belgelenmiş sapma — bkz. docs/adr/). `local`
 *    sağlayıcı harici çağrı yapmaz (approximate: true).
 *  - Provider config-driven: env `ROUTING_PROVIDER` =
 *    `mapbox-directions` (default) | `local`. Directions adapter'ı
 *    SERVER-ONLY import edilir (MAPBOX_SECRET_TOKEN client'a girmez);
 *    client registry'sine bağlanmaz.
 *  - Directions hatası (timeout/mapbox-error/no-route/invalid-response)
 *    → 502 ROUTING_UNAVAILABLE güvenli zarfı; token yok → 503
 *    ROUTING_NOT_CONFIGURED. Sessiz düz çizgi (local'e gizli fallback)
 *    YASAKTIR (ADR-0010) — hata açık iletilir.
 *  - Yanıt boyutu: toplam geometri noktası üst sınırı
 *    (MAX_ROUTE_GEOMETRY_POINTS) — aşılırsa tek kanonik basitleştirici
 *    (src/lib/routing/simplify.ts) devreye girer.
 */

const STOP_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const TRANSPORT_MODES: readonly TransportMode[] = ['walking', 'car', 'bike'];

function validateLatLngObject(value: unknown, field: string): LatLng {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field, reason: 'lat/lng nesnesi bekleniyor' }] },
    });
  }
  const record = value as Record<string, unknown>;
  const unknownKeys = Object.keys(record).filter((k) => k !== 'lat' && k !== 'lng');
  if (unknownKeys.length > 0) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: {
        fields: unknownKeys.map((f) => ({ field: `${field}.${f}`, reason: 'bilinmeyen alan' })),
      },
    });
  }
  return {
    lat: validateLatitude(record.lat, `${field}.lat`),
    lng: validateLongitude(record.lng, `${field}.lng`),
  };
}

function validateStops(value: unknown): RouteStopInput[] {
  if (!Array.isArray(value)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field: 'stops', reason: 'dizi bekleniyor' }] },
    });
  }
  if (value.length < MIN_ROUTE_STOPS || value.length > MAX_ROUTE_STOPS) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: {
        fields: [
          { field: 'stops', reason: `durak sayısı ${MIN_ROUTE_STOPS}..${MAX_ROUTE_STOPS} olmalı` },
        ],
      },
    });
  }
  const seen = new Set<string>();
  return value.map((raw, index) => {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: `stops[${index}]`, reason: 'nesne bekleniyor' }] },
      });
    }
    const record = raw as Record<string, unknown>;
    const unknownKeys = Object.keys(record).filter(
      (k) => k !== 'id' && k !== 'lat' && k !== 'lng',
    );
    if (unknownKeys.length > 0) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: {
          fields: unknownKeys.map((f) => ({
            field: `stops[${index}].${f}`,
            reason: 'bilinmeyen alan',
          })),
        },
      });
    }
    const id = validateBoundedString(record.id, `stops[${index}].id`, {
      min: 1,
      max: 64,
      pattern: STOP_ID_PATTERN,
    });
    if (seen.has(id)) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: {
          fields: [{ field: `stops[${index}].id`, reason: 'yinelenen durak kimliği' }],
        },
      });
    }
    seen.add(id);
    return {
      id,
      position: {
        lat: validateLatitude(record.lat, `stops[${index}].lat`),
        lng: validateLongitude(record.lng, `stops[${index}].lng`),
      },
    };
  });
}

export const POST = withApiHandler(
  { rateLimit: 'routeOptimize', methods: ['POST'], maxBodyBytes: 16 * 1024 },
  async ({ body }) => {
    if (!body) {
      throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    }
    rejectUnknownFields(body, ['stops', 'start', 'end', 'transportMode']);

    const stops = validateStops(body.stops);
    const transportMode = validateEnumValue(
      body.transportMode,
      'transportMode',
      TRANSPORT_MODES,
    );
    const start = body.start !== undefined ? validateLatLngObject(body.start, 'start') : undefined;
    const end = body.end !== undefined ? validateLatLngObject(body.end, 'end') : undefined;

    const providerKind = resolveRoutingProviderKind();
    const routingProvider =
      providerKind === 'local'
        ? createLocalRoutingProvider()
        : createMapboxDirectionsRoutingProvider();

    let optimized;
    try {
      optimized = await routingProvider.optimizeStops({
        stops,
        ...(start ? { start } : {}),
        ...(end ? { end } : {}),
        transportMode,
      });
    } catch (err) {
      // Directions hataları → güvenli zarf; iç mesaj/koordinat/token SIZMAZ.
      // Sessiz local fallback YOK (ADR-0010) — hata açık iletilir.
      if (err instanceof MapboxDirectionsError) {
        if (err.code === 'missing-token') {
          throw new ApiError(
            'ROUTING_NOT_CONFIGURED',
            'Rota servisi yapılandırılmamış.',
            { status: 503 },
          );
        }
        throw new ApiError(
          'ROUTING_UNAVAILABLE',
          'Rota servisi şu anda kullanılamıyor.',
          { status: 502 },
        );
      }
      throw err;
    }

    // Yanıt boyutu güvenliği: toplam geometri noktası üst sınırı
    // (tek kanonik basitleştirici; leg uçları korunur, mesafe/süre
    // Directions'ın gerçek değerleridir ve DEĞİŞTİRİLMEZ).
    const legGeometries = simplifyRouteLegGeometries(
      optimized.legs.map((leg) => leg.geometry ?? []),
      {
        maxTotalPoints: MAX_ROUTE_GEOMETRY_POINTS,
        toleranceMeters: GEOMETRY_SIMPLIFY_TOLERANCE_M,
      },
    );

    // Yanıt: sıra + mesafe/süre + yol geometrisi (additive; §16.2 —
    // koordinatlar DB/log/analytics'e YAZILMAZ, yalnızca anlık yanıt).
    return Response.json({
      orderedStopIds: optimized.orderedStopIds,
      legs: optimized.legs.map((leg, i) => ({
        distanceMeters: leg.distanceMeters,
        durationMin: leg.durationMin,
        geometry: legGeometries[i]!,
      })),
      totalDistanceMeters: optimized.totalDistanceMeters,
      totalDurationMin: optimized.totalDurationMin,
      approximate: providerKind === 'local',
    });
  },
);
