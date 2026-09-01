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
    publishedRoutes: [],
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
  it('panel içeriği PredefinedRouteList render eder', () => {
    const html = renderToStaticMarkup(createElement(CityOverlayHost, { ...baseProps, publishedRoutes: [] }));
    expect(html).toContain('Henüz rota yok.');
  });
  it('NEGATİF (§16.2): bellek-içi kullanıcı rotaları başlangıçta BOŞ — "Rotalarım" yüzeyi render EDİLMEZ (yenileme = temiz liste)', () => {
    const html = renderToStaticMarkup(createElement(CityOverlayHost, baseProps));
    expect(html).not.toContain('Rotalarım');
    expect(html).not.toContain('user-route-list');
    expect(html).not.toContain('user-route-item');
  });
});