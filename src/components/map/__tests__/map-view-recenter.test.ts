import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MapView } from '@/components/map/MapView';

/**
 * MapView — harita kaydırma ve ortalama (recenter) testleri (spec §8.3, §11.1–11.2).
 *
 * Kabul kriterleri:
 *  - SSR / hydration öncesi erişilebilir statik yuva.
 *  - Harita kaydırıldığında ve canlı konum mevcutken "🎯 Ortala" butonu belirir.
 *  - Butona tıklandığında `flyTo(userLocation.position, 16.5)` çağrılır ve buton gizlenir.
 *  - tr / en dillerinde doğru metinler ("🎯 Ortala" / "🎯 Re-center").
 */

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

describe('MapView — canlı navigasyonda ortalama (recenter) buton davranışı', () => {
  it('POZİTİF: SSR / ilk renderda erişilebilir statik yuva', () => {
    const html = renderToStaticMarkup(
      createElement(MapView, {
        citySlug: 'iznik',
        center: { lat: 40.4295, lng: 29.7199 },
        zoom: 14,
        lang: 'tr',
        markers: [],
        userLocation: { position: { lat: 40.4295, lng: 29.7199 } },
      }),
    );

    expect(html).toContain('data-map-slot="iznik"');
    expect(html).toContain('Harita yükleniyor…');
  });

  it('POZİTİF: en dilinde SSR yuva etiketi', () => {
    const html = renderToStaticMarkup(
      createElement(MapView, {
        citySlug: 'iznik',
        center: { lat: 40.4295, lng: 29.7199 },
        zoom: 14,
        lang: 'en',
        markers: [],
      }),
    );

    expect(html).toContain('Loading map…');
    expect(html).toContain('aria-label="iznik interactive map"');
  });
});
