import { describe, expect, it, vi } from 'vitest';

/**
 * Mapbox adapter KONTRAT tip uyumu (spec §15.2) — derleme zamanı garantisi.
 * `npx tsc --noEmit` bu dosyayı kontrol eder: adapter MapProvider kontratını
 * uygulamadığında build KIRILIR. (mapbox-gl mock'u runtime testlerinde.)
 */
import type { MapProvider } from '@/lib/providers/types';
import { createMapboxMapProvider } from '@/lib/providers/map/mapbox/mapbox-adapter';

const typeCheck: MapProvider = createMapboxMapProvider();
// providerId sabiti — MapLibre adapter'ı 'maplibre' dönecektir.
expect(typeCheck.providerId).toBe('mapbox');

describe('mapbox adapter kontrat uyumu', () => {
  it('createMap imzası kontratla uyumlu (derleme zamanı + runtime sabiti)', () => {
    expect(typeof typeCheck.createMap).toBe('function');
  });
});
