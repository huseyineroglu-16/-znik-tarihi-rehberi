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
 */

/** Test enjeksiyonu için export edilen minimal yüzey. */
export interface GeolocationLike {
  getCurrentPosition(
    success: (pos: { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number }) => void,
    error: (err: { code: number; message?: string }) => void,
    options?: PositionOptions,
  ): void;
  watchPosition(
    success: (pos: { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number }) => void,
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
    coords: { latitude: number; longitude: number; accuracy: number };
    timestamp: number;
  }): GeolocationRead {
    return {
      position: { lat: pos.coords.latitude, lng: pos.coords.longitude },
      accuracyMeters: pos.coords.accuracy,
      timestampMs: pos.timestamp,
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
