import { describe, expect, it, vi } from 'vitest';
import {
  GeolocationError,
  createWebGeolocationProvider,
  type GeolocationLike,
} from '@/lib/providers/geolocation/web';
import type { GeolocationUpdate } from '@/lib/providers/types';

/**
 * GeolocationProvider web adapter testleri (spec §15.4, §16.2; §21.8 ruhu).
 * Pozitif: konum okuma + watch. Negatif: izin reddi, timeout, unsupported.
 */

function fakeGeolocationApi(overrides?: {
  getCurrentPosition?: (
    onSuccess: (p: { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number }) => void,
    onError: (e: { code: number }) => void,
  ) => void;
  watchPosition?: (
    onSuccess: (p: { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number }) => void,
    onError: (e: { code: number }) => void,
  ) => number;
}): GeolocationLike {
  const position = {
    coords: { latitude: 40.4295, longitude: 29.7199, accuracy: 12.5 },
    timestamp: 1_700_000_000_000,
  };
  return {
    getCurrentPosition:
      overrides?.getCurrentPosition ?? ((onSuccess) => onSuccess(position)),
    watchPosition:
      overrides?.watchPosition ??
      ((onSuccess) => {
        onSuccess(position);
        return 42;
      }),
    clearWatch: vi.fn(),
  };
}

describe('createWebGeolocationProvider', () => {
  it('happy path: getCurrent konumu kontrat tipine eşler', async () => {
    const provider = createWebGeolocationProvider(() => fakeGeolocationApi());
    const read = await provider.getCurrent();
    expect(read.position).toEqual({ lat: 40.4295, lng: 29.7199 });
    expect(read.accuracyMeters).toBe(12.5);
    expect(read.timestampMs).toBe(1_700_000_000_000);
  });

  it('izin reddi → permission_denied ile reject (güvenli fallback yüzeyi)', async () => {
    const provider = createWebGeolocationProvider(() =>
      fakeGeolocationApi({
        getCurrentPosition: (_s, onError) => onError({ code: 1 }),
      }),
    );
    await expect(provider.getCurrent()).rejects.toMatchObject({
      code: 'permission_denied',
    });
    await expect(provider.getCurrent()).rejects.toBeInstanceOf(GeolocationError);
  });

  it('timeout → timeout kodu; unavailable → position_unavailable', async () => {
    const provider = createWebGeolocationProvider(() =>
      fakeGeolocationApi({
        getCurrentPosition: (_s, onError) => onError({ code: 3 }),
      }),
    );
    await expect(provider.getCurrent()).rejects.toMatchObject({ code: 'timeout' });

    const provider2 = createWebGeolocationProvider(() =>
      fakeGeolocationApi({
        getCurrentPosition: (_s, onError) => onError({ code: 2 }),
      }),
    );
    await expect(provider2.getCurrent()).rejects.toMatchObject({
      code: 'position_unavailable',
    });
  });

  it('unsupported ortam → unsupported; watch tek hata güncellemesi + güvenli unsubscribe', async () => {
    const provider = createWebGeolocationProvider(() => undefined);
    expect(provider.isSupported()).toBe(false);
    await expect(provider.getCurrent()).rejects.toMatchObject({ code: 'unsupported' });

    const updates: GeolocationUpdate[] = [];
    const unsubscribe = provider.watch((u) => updates.push(u));
    expect(updates).toEqual([{ ok: false, code: 'unsupported' }]);
    expect(() => unsubscribe()).not.toThrow();
  });

  it('watch: güncelleme akışı + clearWatch ile durdurma', () => {
    const api = fakeGeolocationApi();
    const provider = createWebGeolocationProvider(() => api);
    const updates: GeolocationUpdate[] = [];
    const unsubscribe = provider.watch((u) => updates.push(u));
    expect(updates[0]).toMatchObject({ ok: true, data: { accuracyMeters: 12.5 } });
    unsubscribe();
    expect(api.clearWatch).toHaveBeenCalledWith(42);
  });

  describe('heading/speed eşleme (T5)', () => {
    function providerWithCoords(coords: {
      latitude: number;
      longitude: number;
      accuracy: number;
      heading?: number | null;
      speed?: number | null;
    }) {
      return createWebGeolocationProvider(() =>
        fakeGeolocationApi({
          getCurrentPosition: (onSuccess) =>
            onSuccess({ coords, timestamp: 1_700_000_000_000 }),
        }),
      );
    }

    it('geçerli heading/speed → kontrat alanlarına eşlenir', async () => {
      const read = await providerWithCoords({
        latitude: 40.4295,
        longitude: 29.7199,
        accuracy: 12.5,
        heading: 270,
        speed: 1.5,
      }).getCurrent();
      expect(read.headingDeg).toBe(270);
      expect(read.speedMps).toBe(1.5);
    });

    it('heading null/NaN/aralık dışı → undefined (uydurma veri YOK)', async () => {
      for (const heading of [null, Number.NaN, -5, 360, 720]) {
        const read = await providerWithCoords({
          latitude: 40.4295,
          longitude: 29.7199,
          accuracy: 12.5,
          heading,
        }).getCurrent();
        expect(read.headingDeg).toBeUndefined();
      }
    });

    it('speed null/NaN/negatif → undefined', async () => {
      for (const speed of [null, Number.NaN, -1]) {
        const read = await providerWithCoords({
          latitude: 40.4295,
          longitude: 29.7199,
          accuracy: 12.5,
          speed,
        }).getCurrent();
        expect(read.speedMps).toBeUndefined();
      }
    });

    it('alan yoksa (eski davranış) headingDeg/speedMps tanımsız kalır', async () => {
      const read = await providerWithCoords({
        latitude: 40.4295,
        longitude: 29.7199,
        accuracy: 12.5,
      }).getCurrent();
      expect(read.headingDeg).toBeUndefined();
      expect(read.speedMps).toBeUndefined();
      expect(read.position).toEqual({ lat: 40.4295, lng: 29.7199 });
    });

    it('sınır değerler: heading 0 ve 359.9, speed 0 geçerli', async () => {
      const r = await providerWithCoords({
        latitude: 40,
        longitude: 29,
        accuracy: 10,
        heading: 0,
        speed: 0,
      }).getCurrent();
      expect(r.headingDeg).toBe(0);
      expect(r.speedMps).toBe(0);

      const r2 = await providerWithCoords({
        latitude: 40,
        longitude: 29,
        accuracy: 10,
        heading: 359.9,
      }).getCurrent();
      expect(r2.headingDeg).toBe(359.9);
    });
  });
});
