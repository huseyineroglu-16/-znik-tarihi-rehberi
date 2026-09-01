import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CityOverlayHost } from '@/components/CityOverlayHost';

describe('CityOverlayHost — SSR (kapalı başlangıç)', () => {
  const baseProps = {
    citySlug: 'iznik',
    lang: 'tr' as const,
    defaultLang: 'tr' as const,
    center: { lat: 40.43, lng: 29.72 },
    zoom: 13,
    approximate: false,
    builderSites: [],
    cityMarkers: [],
    cityModels: [],
    routeTitle: 'Rotalar',
    routeCloseLabel: 'Rota panelini kapat',
    routeCreateLabel: 'Kendi rotanı oluştur',
    children: 'Routes content',
  };
  it('renderlar tek MapView + rota paneli (kapalı) + builder yok', () => {
    const html = renderToStaticMarkup(createElement(CityOverlayHost, baseProps));
    expect(html).toContain('data-map-slot="iznik"');
    expect(html).toContain('route-overlay');
    expect(html).toContain('hidden');
    expect(html).toContain('Kendi rotanı oluştur');
    expect(html).not.toContain('route-builder-overlay');
    expect(html).not.toContain('route-builder-backdrop');
    expect(html).toContain('type="button"');
    expect(html).not.toContain('href="/iznik/rota/olustur"');
  });
  it('panel içeriği children aktarılır', () => {
    const html = renderToStaticMarkup(createElement(CityOverlayHost, { ...baseProps, children: 'Routes content' }));
    expect(html).toContain('Routes content');
  });
});