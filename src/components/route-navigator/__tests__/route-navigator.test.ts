import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MapMarkerData } from '@/lib/providers/types';

/**
 * RouteNavigator testleri (map-3d-pwa; spec §8.3 canlı navigasyon).
 * Harita LİFT EDİLDİ: RouteNavigator panel + render-prop'tur — harita
 * prop'ları children fonksiyonuna verilir; testler mapProps'u data-*
 * özniteliklerine serip SSR çıktısından doğrular (node ortamı; repo deseni).
 *
 * Kabul kriterleri: yüklenme, başarı (çizgi + markerlar + metrikler), routing
 * hatası, GPS reddi, approximate modu, start opsiyonelliği (rn-start markerı
 * YALNIZ start varsa; fitBounds = routeBounds(plan, start)), panel → kompakt
 * bar geçişi, locationFallback notu, aria-live durumu, gizlilik notu (tr/en).
 */

import {
  buildNavigatorMapProps,
  RouteNavigator,
  RouteNavigatorView,
} from '@/components/route-navigator/RouteNavigator';
import { INITIAL_NAVIGATOR_STATE } from '@/components/route-navigator/navigator-core';
import type {
  NavigatorStop,
  RouteNavigatorState,
} from '@/components/route-navigator/navigator-core';

const CENTER = { lat: 40.4403, lng: 29.7203 };
const START = { lat: 40.439, lng: 29.72 };
const STOPS: readonly NavigatorStop[] = [
  { id: 's1', name: 'Ayasofya', lat: 40.44, lng: 29.72 },
  { id: 's2', name: 'Yeşil Cami', lat: 40.441, lng: 29.72 },
  { id: 's3', name: 'Nilüfer Hatun İmareti', lat: 40.442, lng: 29.72 },
];

const ROUTE_POINTS = [
  { lat: 40.439, lng: 29.72 },
  { lat: 40.44, lng: 29.72 },
  { lat: 40.441, lng: 29.72 },
  { lat: 40.442, lng: 29.72 },
];

/** Başarı durumu (plan + metrikler + rota çizgisi). */
function readyState(overrides?: Partial<RouteNavigatorState>): RouteNavigatorState {
  return {
    ...INITIAL_NAVIGATOR_STATE,
    status: 'ready',
    plan: {
      orderedStops: STOPS,
      totalDistanceMeters: 1330,
      totalDurationMin: 18,
      approximate: false,
      routeLinePoints: ROUTE_POINTS,
    },
    remainingStops: STOPS,
    remainingDistanceMeters: 1330,
    ...overrides,
  };
}

/**
 * RouteNavigator (davranışlı) render-prop üzerinden mapProps'u serer.
 * SSR'da effect çalışmaz → durum loading'dir; mapProps o anlık görüntüden
 * üretilir (markers/routeLines fitBounds plan'a bağlıdır).
 */
function renderNavigator(options?: {
  lang?: 'tr' | 'en';
  start?: { lat: number; lng: number } | undefined;
  includeStartKey?: boolean;
}): string {
  return renderToStaticMarkup(
    createElement(RouteNavigator, {
      citySlug: 'iznik',
      lang: options?.lang ?? 'tr',
      stops: STOPS,
      ...(options?.includeStartKey && options.start !== undefined
        ? { start: options.start }
        : {}),
      transportMode: 'walking',
      approximate: false,
      children: (mapProps: {
        markers: readonly MapMarkerData[];
        routeLines: readonly unknown[];
        userLocation: unknown;
        focusUserLocation: boolean;
        fitBounds: unknown;
      }) =>
        createElement('div', {
          className: 'map-props-stub',
          'data-markers': JSON.stringify(
            (mapProps.markers ?? []).map((m) => ({
              id: m.id,
              kind: m.kind,
              icon: m.icon ?? null,
            })),
          ),
          'data-route-lines': JSON.stringify(mapProps.routeLines ?? []),
          'data-user-location': JSON.stringify(mapProps.userLocation ?? null),
          'data-focus-user-location': String(mapProps.focusUserLocation ?? false),
          'data-fit-bounds': JSON.stringify(mapProps.fitBounds ?? null),
        }),
    }),
  );
}

function renderView(
  state: RouteNavigatorState,
  props?: {
    lang?: 'tr' | 'en';
    approximate?: boolean;
    onExit?: boolean;
    start?: { lat: number; lng: number } | undefined;
    locationFallback?: boolean;
  },
): string {
  return renderToStaticMarkup(
    createElement(RouteNavigatorView, {
      citySlug: 'iznik',
      lang: props?.lang ?? 'tr',
      start: props?.start,
      approximate: props?.approximate ?? false,
      locationFallback: props?.locationFallback ?? false,
      state,
      onStart: () => undefined,
      onStop: () => undefined,
      onRetry: () => undefined,
      ...(props?.onExit ? { onExit: () => undefined } : {}),
    }),
  );
}

/** data-* özniteliğinden serileştirilmiş değeri çözer. */
function attr(html: string, name: string): unknown {
  const match = new RegExp(`${name}="([^"]*)"`, 'u').exec(html);
  if (!match) throw new Error(`öznitelik bulunamadı: ${name}`);
  return JSON.parse(
    match[1]!.replace(/&quot;/g, '"').replace(/&amp;/g, '&'),
  );
}

describe('buildNavigatorMapProps — harita prop’ları (saf)', () => {
  it('POZİTİF: start VAR → markerlar yalnız durak (rn-start YOK)', () => {
    const map = buildNavigatorMapProps({
      lang: 'tr',
      stops: STOPS,
      start: START,
      state: readyState(),
    });
    // rn-start marker'ı kaldırıldı — başlangıç userLocation (mavi daire) ile gösterilir
    const markers = map.markers.map((m) => m.id);
    expect(markers).not.toContain('rn-start');
    expect(markers).toEqual(['rn-stop-s1', 'rn-stop-s2', 'rn-stop-s3']);
    // preview'da GPS yokken sentetik userLocation (mavi daire, heading yok)
    expect(map.userLocation).toEqual({ position: START });
  });

  it('POZİTİF (start’sız akış): start YOK → marker sadece durak; userLocation null', () => {
    const map = buildNavigatorMapProps({
      lang: 'tr',
      stops: STOPS,
      start: undefined,
      state: readyState(),
    });
    const markers = map.markers.map((m) => m.id);
    expect(markers).not.toContain('rn-start');
    expect(markers).toEqual(['rn-stop-s1', 'rn-stop-s2', 'rn-stop-s3']);
    // start yok → sentetik userLocation da yok
    expect(map.userLocation).toBeNull();
  });

  it('POZİTİF: plan hazır → rota çizgisi + fitBounds = routeBounds(plan, start)', () => {
    const map = buildNavigatorMapProps({
      lang: 'tr',
      stops: STOPS,
      start: START,
      state: readyState(),
    });
    expect(map.routeLines).toHaveLength(1);
    expect(map.routeLines[0]!.id).toBe('rn-route');
    expect(map.routeLines[0]!.role).toBe('active');
    // ROUTE_POINTS + START: güney 40.439, kuzey 40.442, lng 29.72
    expect(map.fitBounds).toEqual({
      west: 29.72,
      south: 40.439,
      east: 29.72,
      north: 40.442,
    });
  });

  it('POZİTİF: plan YOK (loading) → çizgi yok, fitBounds null, odak kapalı, sentetik userLocation var (preview)', () => {
    const map = buildNavigatorMapProps({
      lang: 'tr',
      stops: STOPS,
      start: START,
      state: INITIAL_NAVIGATOR_STATE,
    });
    expect(map.routeLines).toEqual([]);
    expect(map.fitBounds).toBeNull();
    expect(map.focusUserLocation).toBe(false);
    // PREVIEW: start var → sentetik mavi daire
    expect(map.userLocation).toEqual({ position: START });
  });

  it('POZİTİF: plan YOK, start YOK → userLocation null', () => {
    const map = buildNavigatorMapProps({
      lang: 'tr',
      stops: STOPS,
      start: undefined,
      state: INITIAL_NAVIGATOR_STATE,
    });
    expect(map.userLocation).toBeNull();
  });

  it('POZİTİF: focusUserLocation YALNIZ aktif navigasyonda', () => {
    const idle = buildNavigatorMapProps({
      lang: 'tr',
      stops: STOPS,
      state: readyState(),
    });
    const active = buildNavigatorMapProps({
      lang: 'tr',
      stops: STOPS,
      state: readyState({ navigation: 'active' }),
    });
    expect(idle.focusUserLocation).toBe(false);
    expect(active.focusUserLocation).toBe(true);
  });

  it('POZİTİF: canlı konum + yön userLocation prop’una geçer', () => {
    const map = buildNavigatorMapProps({
      lang: 'tr',
      stops: STOPS,
      state: readyState({
        navigation: 'active',
        userLocation: {
          position: { lat: 40.4395, lng: 29.7201 },
          accuracyMeters: 12,
          headingDeg: 90,
        },
      }),
    });
    expect(map.userLocation).toEqual({
      position: { lat: 40.4395, lng: 29.7201 },
      accuracyMeters: 12,
      headingDeg: 90,
    });
  });
});

describe('RouteNavigator — yüklenme (ilk render / SSR, render-prop)', () => {
  it('POZİTİF: mount anında yüklenme durumu; rota çizgisi/metrik YOK', () => {
    const html = renderNavigator();
    expect(html).toContain('Rota hesaplanıyor');
    // Loading'de rota çizgisi ve konum yok (render-prop üzerinden)
    expect(attr(html, 'data-route-lines')).toEqual([]);
    expect(attr(html, 'data-user-location')).toBeNull();
    expect(attr(html, 'data-fit-bounds')).toBeNull();
    // aria-live durum alanı mevcut (ekran okuyucu)
    expect(html).toContain('aria-live="polite"');
  });

  it('POZİTİF: start YOK → rn-start markerı render edilmez (mapProps)', () => {
    const html = renderNavigator();
    const markers = attr(html, 'data-markers') as { id: string }[];
    expect(markers.map((m) => m.id)).toEqual([
      'rn-stop-s1',
      'rn-stop-s2',
      'rn-stop-s3',
    ]);
  });

  it('POZİTİF: start VAR → rn-start YOK (userLocation mavi daire yeterli); userLocation snapshot’ta sentetik', () => {
    const html = renderNavigator({ start: START, includeStartKey: true });
    const markers = attr(html, 'data-markers') as { id: string; kind: string; icon: string | null }[];
    const ids = markers.map((m) => m.id);
    expect(ids).not.toContain('rn-start');
    expect(ids).toEqual(['rn-stop-s1', 'rn-stop-s2', 'rn-stop-s3']);
    // SSR loading durumunda userLocation snapshot'ta sentetik olarak gelir
    const ul = attr(html, 'data-user-location') as { position: { lat: number; lng: number } } | null;
    expect(ul).not.toBeNull();
    if (ul) expect(ul.position).toEqual({ lat: START.lat, lng: START.lng });
  });
});

describe('RouteNavigatorView — başarı durumu (panel: metrikler + duraklar)', () => {
  it('POZİTİF: metrikler, durak sırası, gizlilik notu, başlat düğmesi', () => {
    const html = renderView(readyState(), { start: START });
    expect(html).toContain('1.3 km'); // toplam mesafe
    expect(html).toContain('18 dk'); // tahmini süre
    expect(html).toContain('Kalan mesafe');
    expect(html).toContain('Durak sırası');
    // Optimize sırayla durak adları
    const i1 = html.indexOf('Ayasofya');
    const i2 = html.indexOf('Yeşil Cami');
    const i3 = html.indexOf('Nilüfer Hatun İmareti');
    expect(i1).toBeGreaterThan(-1);
    expect(i1).toBeLessThan(i2);
    expect(i2).toBeLessThan(i3);
    // start VAR → başlangıç konumunun iletildiği gizlilik notu (tr)
    expect(html).toContain('başlangıç konumunuz Mapbox');
    expect(html).toContain('Tura Başla');
  });

  it('POZİTİF: start YOK → durak koordinatları gizlilik notu (start geçmez)', () => {
    const html = renderView(readyState());
    expect(html).toContain(
      'Rota hesabı için durak koordinatları Mapbox',
    );
    expect(html).not.toContain('başlangıç konumunuz');
  });

  it('POZİTİF: locationFallback → "rota ilk duraktan başlar" bilgilendirmesi', () => {
    const html = renderView(readyState(), { locationFallback: true });
    expect(html).toContain('Konum alınamadı; rota ilk duraktan başlar.');
  });

  it('POZİTİF: geçilen duraklar işaretlenir; kalan mesafe küçülür', () => {
    const html = renderView(
      readyState({
        passedCount: 1,
        remainingStops: STOPS.slice(1),
        remainingDistanceMeters: 890,
      }),
    );
    expect(html).toContain('(geçildi)');
    expect(html).toContain('890 m');
  });
});

describe('RouteNavigatorView — hata durumları', () => {
  it('NEGATİF: routing hatası → server güvenli mesajı + Yeniden dene düğmesi', () => {
    const html = renderView({
      ...INITIAL_NAVIGATOR_STATE,
      status: 'error',
      error: { kind: 'routing', message: 'Rota servisi şu anda kullanılamıyor.' },
    });
    expect(html).toContain('Rota servisi şu anda kullanılamıyor.');
    expect(html).toContain('Yeniden dene');
  });

  it('NEGATİF: bozuk yanıt → generic güvenli mesaj (içerik sızmaz)', () => {
    const html = renderView({
      ...INITIAL_NAVIGATOR_STATE,
      status: 'error',
      error: { kind: 'routing', message: null },
    });
    expect(html).toContain('Rota hesaplanamadı');
  });

  it('NEGATİF: offline (fetch hatası) → ayrı offline mesajı', () => {
    const html = renderView({
      ...INITIAL_NAVIGATOR_STATE,
      status: 'error',
      error: { kind: 'offline' },
    });
    expect(html).toContain('İnternet bağlantısı kurulamadı');
  });

  it('NEGATİF: GPS reddi → açık mesaj; panel yerinde kalır (statik rota)', () => {
    const html = renderView(
      readyState({ gps: 'denied', navigation: 'stopped' }),
    );
    expect(html).toContain('Konum izni reddedildi');
    // Panel görünür (kompakt bar DEĞİL)
    expect(html).toContain('class="route-navigator__panel"');
  });
});

describe('RouteNavigatorView — approximate (local provider) modu', () => {
  it('POZİTİF: yaklaşık rota etiketi; Mapbox gizlilik notu GÖSTERİLMEZ (yanıltıcı olmaz)', () => {
    const html = renderView(
      readyState({
        plan: {
          orderedStops: STOPS,
          totalDistanceMeters: 1330,
          totalDurationMin: 18,
          approximate: true,
          routeLinePoints: ROUTE_POINTS,
        },
      }),
    );
    expect(html).toContain('Yaklaşık rota (kuş uçuşu mesafe)');
    expect(html).not.toContain('Mapbox');
  });
});

describe('i18n (whitelist tr/en — ADR-0005)', () => {
  it('POZİTİF: en dilinde etiketler ve gizlilik notu İngilizce', () => {
    const html = renderView(readyState(), { lang: 'en', start: START });
    expect(html).toContain('Total distance');
    expect(html).toContain('Stop order');
    expect(html).toContain(
      'Stop coordinates and your start location are sent to Mapbox',
    );
    expect(html).toContain('Start tour');
  });
});

describe('erişilebilirlik + ek kontroller', () => {
  it('POZİTİF: aria-live durum duyurusu reroute sırasında güncellenir', () => {
    const html = renderView(readyState({ rerouting: true }));
    expect(html).toContain('Rota yeniden hesaplanıyor');
  });

  it('POZİTİF: onExit verilirse çık düğmesi render edilir', () => {
    const html = renderView(readyState(), { onExit: true });
    expect(html).toContain('Navigasyondan çık');
  });

  it('POZİTİF: satır içi style YOK (CSP §9.4 — sınıf tabanlı görünüm)', () => {
    const html = renderView(readyState());
    expect(html).not.toMatch(/style="/u);
    expect(html).toContain('class="route-navigator__panel"');
  });
});

describe('iki aşamalı akış — panel → kompakt bar geçişi (tek harita)', () => {
  it('POZİTİF: ÖNİZLEME (navigation idle) — tam panel, "Tura Başla"; kompakt bar YOK', () => {
    const html = renderView(readyState()); // navigation: 'idle'
    expect(html).toContain('class="route-navigator__panel"');
    expect(html).toContain('1.3 km');
    expect(html).toContain('Durak sırası');
    expect(html).toContain('Tura Başla');
    // Kompakt bar render edilmedi
    expect(html).not.toContain('route-navigator__bar');
    expect(html).not.toContain('Durdur');
    expect(html).not.toContain('Devam et');
  });

  it('POZİTİF: TURA BAŞLA (navigation active) — panel KAPANIR, kompakt bar (Durdur/Çık + kalan mesafe)', () => {
    const html = renderView(
      readyState({
        navigation: 'active',
        gps: 'active',
        remainingDistanceMeters: 980,
        userLocation: {
          position: { lat: 40.4395, lng: 29.7201 },
          accuracyMeters: 12,
          headingDeg: 90,
        },
      }),
      { onExit: true },
    );
    // Kompakt üst bar
    expect(html).toContain('route-navigator__bar');
    expect(html).toContain('Durdur');
    expect(html).toContain('Navigasyondan çık');
    expect(html).toContain('980 m'); // kalan mesafe bar'da
    // Panel KAPALI: durak listesi/metrik başlıkları YOK
    expect(html).not.toContain('route-navigator__panel');
    expect(html).not.toContain('Durak sırası');
    expect(html).not.toContain('Tura Başla');
    // Odak AÇIK (ilk konumda flyTo — render-prop testlerinde ayrıca doğrulanır)
    expect(html).toContain('Canlı navigasyon açık');
  });

  it('POZİTİF: DURDUR (navigation stopped) — panel geri açılır; düğme "Devam et"', () => {
    const html = renderView(
      readyState({
        navigation: 'stopped',
        userLocation: {
          position: { lat: 40.4395, lng: 29.7201 },
          accuracyMeters: 12,
        },
      }),
    );
    expect(html).toContain('class="route-navigator__panel"');
    expect(html).toContain('Devam et');
    expect(html).not.toContain('Tura Başla');
    // Kompakt bar kapandı
    expect(html).not.toContain('route-navigator__bar');
  });

  it('NEGATİF: GPS reddi → statik rota + mesaj; odak KAPALI (konuma zoom YOK)', () => {
    const map = buildNavigatorMapProps({
      lang: 'tr',
      stops: STOPS,
      state: readyState({ gps: 'denied', navigation: 'stopped' }),
    });
    // Konum hiç gelmedi → odak kapalı
    expect(map.focusUserLocation).toBe(false);
    expect(map.userLocation).toBeNull();
  });

  it('POZİTİF: aktif navigasyonda render-prop mapProps odak AÇIK (flyTo)', () => {
    const map = buildNavigatorMapProps({
      lang: 'tr',
      stops: STOPS,
      state: readyState({
        navigation: 'active',
        gps: 'active',
        userLocation: {
          position: { lat: 40.4395, lng: 29.7201 },
          accuracyMeters: 12,
        },
      }),
    });
    expect(map.focusUserLocation).toBe(true);
    expect(map.userLocation).not.toBeNull();
    expect(map.userLocation?.position).toEqual({ lat: 40.4395, lng: 29.7201 });
  });

  it('POZİTİF: canlı konum güncellemesi mapProps userLocation üzerine kesintisiz yansır', () => {
    const map = buildNavigatorMapProps({
      lang: 'en',
      stops: STOPS,
      state: readyState({
        navigation: 'active',
        gps: 'active',
        userLocation: {
          position: { lat: 40.4405, lng: 29.7215 },
          accuracyMeters: 8,
          headingDeg: 180,
        },
      }),
    });
    expect(map.userLocation).toEqual({
      position: { lat: 40.4405, lng: 29.7215 },
      accuracyMeters: 8,
      headingDeg: 180,
    });
  });
});

