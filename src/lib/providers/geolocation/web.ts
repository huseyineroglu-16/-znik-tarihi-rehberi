import type {
  GeolocationErrorCode,
  GeolocationOptions,
  GeolocationProvider,
  GeolocationRead,
  GeolocationUpdate,
} from '@/lib/providers/types';

/**
 * Web GeolocationProvider adapter'ı (spec §15.2, §15.4, §16.2).
 *
 * Sahiplik: map-3d-pwa. `navigator.geolocation` YALNIZCA bu dosyada kullanılır
 * (spec §15.4 doğrudan browser API yasağı — bileşenler kontrata bağımlıdır).
 *
 * Kurallar:
 *  - Yalnızca FOREGROUND kullanım (tek atım / watch); arka plan takibi
 *    garanti edilmez (spec §16.2).
 *  - Konum verisi provider'da saklanmaz; yalnızca çağırana iletilir.
 *  - İzin reddi → GeolocationErrorCode ile güvenli hata (fallback UI
 *    çağıranın sorumluluğunda; provider çökmez).
 *  - heading/speed normalize edilir: geçersiz (null/NaN/aralık dışı)
 *    değerler undefined'a düşer — kontrat gereği uydurma veri İLETİLMEZ.
 */

/** Test enjeksiyonu için export edilen minimal yüzey (heading/speed dahil). */
export interface GeolocationLike {
  getCurrentPosition(
    success: (pos: {
      coords: {
        latitude: number;
        longitude: number;
        accuracy: number;
        heading?: number | null;
        speed?: number | null;
      };
      timestamp: number;
    }) => void,
    error: (err: { code: number; message?: string }) => void,
    options?: PositionOptions,
  ): void;
  watchPosition(
    success: (pos: {
      coords: {
        latitude: number;
        longitude: number;
        accuracy: number;
        heading?: number | null;
        speed?: number | null;
      };
      timestamp: number;
    }) => void,
    error: (err: { code: number; message?: string }) => void,
    options?: PositionOptions,
  ): number;
  clearWatch(id: number): void;
}

function toErrorCode(code: number): GeolocationErrorCode {
  switch (code) {
    case 1:
      return 'permission_denied';
    case 2:
      return 'position_unavailable';
    case 3:
      return 'timeout';
    default:
      return 'position_unavailable';
  }
}

function toPositionOptions(options?: GeolocationOptions): PositionOptions {
  return {
    ...(options?.timeoutMs !== undefined ? { timeout: options.timeoutMs } : {}),
    ...(options?.maximumAgeMs !== undefined
      ? { maximumAge: options.maximumAgeMs }
      : {}),
    ...(options?.highAccuracy !== undefined
      ? { enableHighAccuracy: options.highAccuracy }
      : {}),
  };
}

export class GeolocationError extends Error {
  constructor(readonly code: GeolocationErrorCode) {
    super(`geolocation: ${code}`);
    this.name = 'GeolocationError';
  }
}

/**
 * @param geolocationGeolocation test edilebilirlik için opsiyonel enjeksiyon
 *   (varsayılan: çalışma zamanında navigator.geolocation).
 */
/**
 * Heading normalize (spec §15.4 / GeolocationRead kontratı):
 * yalnızca [0, 360) finite değerler kabul; null/undefined/NaN/±Infinity
 * ve aralık dışı değerler → undefined (fail-closed; uydurma veri YOK).
 */
function normalizeHeadingDeg(heading: number | null | undefined): number | undefined {
  if (heading === null || heading === undefined) return undefined;
  if (!Number.isFinite(heading)) return undefined;
  if (heading < 0 || heading >= 360) return undefined;
  return heading;
}

/**
 * Speed normalize (m/s): yalnızca finite, negatif-olmayan değerler kabul;
 * null/undefined/NaN/±Infinity ve negatif değerler → undefined.
 */
function normalizeSpeedMps(speed: number | null | undefined): number | undefined {
  if (speed === null || speed === undefined) return undefined;
  if (!Number.isFinite(speed)) return undefined;
  if (speed < 0) return undefined;
  return speed;
}

export function createWebGeolocationProvider(
  getGeolocation: () => GeolocationLike | undefined = () =>
    typeof navigator !== 'undefined' ? (navigator.geolocation as GeolocationLike | undefined) : undefined,
): GeolocationProvider {
  function requireApi(): GeolocationLike {
    const api = getGeolocation();
    if (!api) throw new GeolocationError('unsupported');
    return api;
  }

  function read(pos: {
    coords: {
      latitude: number;
      longitude: number;
      accuracy: number;
      heading?: number | null;
      speed?: number | null;
    };
    timestamp: number;
  }): GeolocationRead {
    const headingDeg = normalizeHeadingDeg(pos.coords.heading);
    const speedMps = normalizeSpeedMps(pos.coords.speed);
    return {
      position: { lat: pos.coords.latitude, lng: pos.coords.longitude },
      accuracyMeters: pos.coords.accuracy,
      timestampMs: pos.timestamp,
      ...(headingDeg !== undefined ? { headingDeg } : {}),
      ...(speedMps !== undefined ? { speedMps } : {}),
    };
  }

  return {
    isSupported(): boolean {
      return getGeolocation() !== undefined;
    },

    getCurrent(options?: GeolocationOptions): Promise<GeolocationRead> {
      return new Promise((resolve, reject) => {
        let api: GeolocationLike;
        try {
          api = requireApi();
        } catch (err) {
          reject(err);
          return;
        }
        api.getCurrentPosition(
          (pos) => resolve(read(pos)),
          (err) => reject(new GeolocationError(toErrorCode(err.code))),
          toPositionOptions(options),
        );
      });
    },

    watch(
      onUpdate: (update: GeolocationUpdate) => void,
      options?: GeolocationOptions,
    ): () => void {
      let watchId: number | null = null;
      try {
        const api = requireApi();
        watchId = api.watchPosition(
          (pos) => onUpdate({ ok: true, data: read(pos) }),
          (err) => onUpdate({ ok: false, code: toErrorCode(err.code) }),
          toPositionOptions(options),
        );
      } catch {
        // unsupported → tek hata güncellemesi; unsubscribe güvenli no-op
        onUpdate({ ok: false, code: 'unsupported' });
      }
      return () => {
        if (watchId !== null) {
          try {
            requireApi().clearWatch(watchId);
          } catch {
            // API bu anda yoksa temizlenecek şey de yok
          }
          watchId = null;
        }
      };
    },
  };
}
