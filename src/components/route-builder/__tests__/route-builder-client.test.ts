import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MapMarkerData } from '@/lib/providers/types';

/**
 * RouteBuilderClient — tek haritalı GPS akışı (map-3d-pwa; spec §8.3, §16.2).
 *
 * Kabul kriterleri:
 *  - TEST_START_POINT KALDIRILDI (kaynak taraması; start = gerçek konum
 *    veya YOK → server stops[0] semantiği).
 *  - resolveStart: konum VAR → located; reddi/timeout/unsupported/geçersiz
 *    koordinat → fallback (rota BLOKLANMAZ).
 *  - §16.2: konum storage'a/URL'ye YAZILMAZ (kaynak taraması —
 *    localStorage/sessionStorage/cookie/history YASAK).
 *  - Seçim aşaması: full-viewport MapView (şehir markerları) + sheet formu.
 *  - Oturum aşaması: render-prop ile MapView, Navigator mapProps'ları + şehir
 *    markerlarıyla birleştirilmiş alır (rn-start YALNIZ start varsa).
 */

// ─── registry mock (resolveStart provider arkasından test edilir) ───
const geolocationMock = vi.hoisted(() => ({
  isSupported: vi.fn<() => boolean>(),
  getCurrent: vi.fn(),
}));

vi.mock('@/lib/providers/registry', () => ({
  getProviderRegistry: () => ({ geolocation: geolocationMock }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
}));

// ─── MapView mock: prop'ları data-* özniteliklerine serer ───
vi.mock('@/components/map/MapView', () => ({
  MapView: (props: Record<string, unknown>) =>
    createElement('div', {
      className: 'map-view-stub',
      'data-city': String(props.citySlug),
      'data-markers': JSON.stringify(
        ((props.markers ?? []) as MapMarkerData[]).map((m) => m.id),
      ),
      'data-models': JSON.stringify(
        ((props.models ?? []) as Array<{ id: string }>).map((m) => m.id),
      ),
      'data-route-lines': JSON.stringify(props.routeLines ?? []),
      'data-user-location': JSON.stringify(props.userLocation ?? null),
      'data-focus-user-location': String(props.focusUserLocation ?? false),
      'data-fit-bounds': JSON.stringify(props.fitBounds ?? null),
    }),
}));

import { createMapExtrasStore } from '@/lib/map/extras-store';
import {
  CURRENT_POSITION_TIMEOUT_MS,
  mergeRouteMarkers,
  normalizeUserRouteName,
  resolveStart,
  RouteBuilderClient,
  RouteBuilderSessionView,
  toNavigatorStops,
  USER_ROUTE_NAME_MAX_LENGTH,
  type NavigatorSession,
  type RouteBuilderSite,
  type UserRouteDraft,
} from '@/components/route-builder/RouteBuilderClient';
import { RouteBuilderSelectionSheet } from '@/components/route-builder/RouteBuilderSelectionSheet';
import type { NavigatorStop } from '@/components/route-navigator/navigator-core';

const CENTER = { lat: 40.4403, lng: 29.7203 };
const STOPS: readonly NavigatorStop[] = [
  { id: 's1', name: 'Ayasofya', lat: 40.44, lng: 29.72 },
  { id: 's2', name: 'Yeşil Cami', lat: 40.441, lng: 29.72 },
];

const CITY_MARKERS: readonly MapMarkerData[] = [
  {
    id: 'site:ayasofya',
    position: { lat: 40.44, lng: 29.72 },
    title: 'Ayasofya',
    kind: 'site',
    icon: 'site',
    metadata: { targetPath: '/iznik/eser/ayasofya' },
  },
];

const SITES: readonly RouteBuilderSite[] = [
  { slug: 's1', name: 'Ayasofya', lat: 40.44, lng: 29.72 },
  { slug: 's2', name: 'Yeşil Cami', lat: 40.441, lng: 29.72 },
];

/** data-* özniteliğinden serileştirilmiş değeri çözer. */
function attr(html: string, name: string): unknown {
  const match = new RegExp(`${name}="([^"]*)"`, 'u').exec(html);
  if (!match) throw new Error(`öznitelik bulunamadı: ${name}`);
  return JSON.parse(
    match[1]!.replace(/&quot;/g, '"').replace(/&amp;/g, '&'),
  );
}

beforeEach(() => {
  geolocationMock.isSupported.mockReset().mockReturnValue(true);
  geolocationMock.getCurrent.mockReset();
});

describe('resolveStart — tek atımlık GPS (provider arkasında, §16.2)', () => {
  it('POZİTİF: konum VAR → located (start = konum)', async () => {
    geolocationMock.getCurrent.mockResolvedValue({
      position: { lat: 40.4395, lng: 29.7201 },
      accuracyMeters: 12,
      timestampMs: 1,
    });
    const result = await resolveStart();
    expect(result).toEqual({
      kind: 'located',
      start: { lat: 40.4395, lng: 29.7201 },
    });
    // ~8sn istemci üst sınırı provider timeout'una geçilir
    expect(geolocationMock.getCurrent).toHaveBeenCalledWith({
      timeoutMs: CURRENT_POSITION_TIMEOUT_MS,
      highAccuracy: true,
    });
  });

  it('NEGATİF: izin reddi / timeout (provider hatası) → fallback (rota BLOKLANMAZ)', async () => {
    geolocationMock.getCurrent.mockRejectedValue(new Error('permission_denied'));
    expect(await resolveStart()).toEqual({ kind: 'fallback' });

    geolocationMock.getCurrent.mockRejectedValue(new Error('timeout'));
    expect(await resolveStart()).toEqual({ kind: 'fallback' });
  });

  it('NEGATİF: desteklenmeyen cihaz → fallback; getCurrent ÇAĞRILMAZ', async () => {
    geolocationMock.isSupported.mockReturnValue(false);
    expect(await resolveStart()).toEqual({ kind: 'fallback' });
    expect(geolocationMock.getCurrent).not.toHaveBeenCalled();
  });

  it('NEGATİF: geçersiz koordinat (NaN) → fallback (uydurma start YOK)', async () => {
    geolocationMock.getCurrent.mockResolvedValue({
      position: { lat: Number.NaN, lng: 29.7201 },
      accuracyMeters: 12,
      timestampMs: 1,
    });
    expect(await resolveStart()).toEqual({ kind: 'fallback' });
  });

  it('NEGATİF: WGS84 aralık dışı GPS okuması (lat > 90) → fallback', async () => {
    geolocationMock.getCurrent.mockResolvedValue({
      position: { lat: 91.5, lng: 29.7201 },
      accuracyMeters: 12,
      timestampMs: 1,
    });
    expect(await resolveStart()).toEqual({ kind: 'fallback' });
  });

  it('NEGATİF: WGS84 aralık dışı GPS okuması (lat < -90) → fallback', async () => {
    geolocationMock.getCurrent.mockResolvedValue({
      position: { lat: -90.0001, lng: 29.7201 },
      accuracyMeters: 12,
      timestampMs: 1,
    });
    expect(await resolveStart()).toEqual({ kind: 'fallback' });
  });

  it('NEGATİF: WGS84 aralık dışı GPS okuması (lng > 180) → fallback', async () => {
    geolocationMock.getCurrent.mockResolvedValue({
      position: { lat: 40.4395, lng: 180.5 },
      accuracyMeters: 12,
      timestampMs: 1,
    });
    expect(await resolveStart()).toEqual({ kind: 'fallback' });
  });

  it('NEGATİF: WGS84 aralık dışı GPS okuması (lng < -180) → fallback', async () => {
    geolocationMock.getCurrent.mockResolvedValue({
      position: { lat: 40.4395, lng: -181 },
      accuracyMeters: 12,
      timestampMs: 1,
    });
    expect(await resolveStart()).toEqual({ kind: 'fallback' });
  });

  it('POZİTİF: WGS84 sınır değerleri (±90 / ±180) GEÇERLİ → located', async () => {
    geolocationMock.getCurrent.mockResolvedValue({
      position: { lat: 90, lng: 180 },
      accuracyMeters: 12,
      timestampMs: 1,
    });
    expect(await resolveStart()).toEqual({
      kind: 'located',
      start: { lat: 90, lng: 180 },
    });

    geolocationMock.getCurrent.mockResolvedValue({
      position: { lat: -90, lng: -180 },
      accuracyMeters: 12,
      timestampMs: 1,
    });
    expect(await resolveStart()).toEqual({
      kind: 'located',
      start: { lat: -90, lng: -180 },
    });
  });

  it('POZİTİF: istemci üst sınırı ~8sn', () => {
    expect(CURRENT_POSITION_TIMEOUT_MS).toBe(8000);
  });
});

describe('kaynak taraması — TEST_START_POINT ve §16.2 storage yasağı', () => {
  // Yorumlar ayıklanır — yalnızca GERÇEK kod kullanımı ihlal sayılır
  // (static-scan.test.ts deseni).
  const SOURCE_RAW = readFileSync(
    resolve(process.cwd(), 'src/components/route-builder/RouteBuilderClient.tsx'),
    'utf8',
  );
  const SOURCE = SOURCE_RAW.replace(/\/\*[\s\S]*?\*\//g, '').replace(
    /(^|[^:'"])\/\/[^\n]*/g,
    '$1',
  );

  it('TEST_START_POINT kodda YOK (start = gerçek konum veya yok)', () => {
    expect(SOURCE).not.toContain('TEST_START_POINT');
    expect(SOURCE).not.toContain('40.42010892435537');
  });

  it('NEGATİF: konum storage/URL/log yüzeylerine YAZILMAZ (§16.2)', () => {
    expect(SOURCE).not.toContain('localStorage');
    expect(SOURCE).not.toContain('sessionStorage');
    expect(SOURCE).not.toContain('document.cookie');
    expect(SOURCE).not.toContain('history.pushState');
    expect(SOURCE).not.toContain('history.replaceState');
    expect(SOURCE).not.toContain('URLSearchParams');
    // Konum analytics'e de yazılmaz
    expect(SOURCE).not.toContain('analytics');
  });
});

describe('seçim aşaması — full-viewport harita + sheet formu', () => {
  function renderSelection(lang: 'tr' | 'en' = 'tr'): string {
    return renderToStaticMarkup(
      createElement(RouteBuilderClient, {
        sites: SITES,
        lang,
        citySlug: 'iznik',
        center: CENTER,
        zoom: 15,
        approximate: false,
        cityMarkers: CITY_MARKERS,
      }),
    );
  }

  it('POZİTİF: seçim formu korunur (ulaşım/duraklar/Rotayı Oluştur) + GPS ipucu', () => {
    const html = renderSelection();
    expect(html).toContain('Kendi rotanı oluştur');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('Rotayı Oluştur');
    expect(html).toContain('izin vermezseniz rota ilk duraktan başlar');
    // Test başlangıç konumu etiketi YOK (kaldırıldı)
    expect(html).not.toContain('Test başlangıç konumu');
  });

  it('POZİTİF: MapView yalnız şehir markerlarıyla render edilir (rota YOK)', () => {
    const html = renderSelection();
    expect(attr(html, 'data-markers')).toEqual(['site:ayasofya']);
    expect(attr(html, 'data-route-lines')).toEqual([]);
    expect(attr(html, 'data-fit-bounds')).toBeNull();
    expect(attr(html, 'data-focus-user-location')).toBe(false);
  });

  it('POZİTİF: approximate (local) → üçüncü tarafa iletim notu YOK', () => {
    const html = renderToStaticMarkup(
      createElement(RouteBuilderClient, {
        sites: SITES,
        lang: 'tr',
        citySlug: 'iznik',
        center: CENTER,
        zoom: 15,
        approximate: true,
        cityMarkers: CITY_MARKERS,
      }),
    );
    expect(html).not.toContain('Mapbox');
    expect(html).toContain('üçüncü tarafa iletilmez');
  });

  it('POZİTİF: seçim SSR — overlay + sheet render edilir, MapView/flow__map YOK', () => {
    const store = createMapExtrasStore();
    const onClose = vi.fn();
    const html = renderToStaticMarkup(
      createElement(RouteBuilderClient, {
        sites: SITES,
        lang: 'tr',
        citySlug: 'iznik',
        center: CENTER,
        zoom: 15,
        approximate: false,
        cityMarkers: CITY_MARKERS,
        embedded: { store, onClose },
      }),
    );

    // Overlay yapısı: backdrop seçim aşamasında render edilir (blur; tura geçince kalkar)
    expect(html).toContain('route-builder-overlay');
    expect(html).toContain('route-builder-backdrop');
    expect(html).toContain('route-builder-sheet');

    // Harita YOK
    expect(html).not.toContain('route-builder-flow__map');
    expect(html).not.toContain('map-view-stub');
    expect(html).not.toContain('data-map-slot');

    // Sheet içeriği
    expect(html).toContain('Kendi rotanı oluştur');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('Rotayı Oluştur');

    // SSR'da effect çalışmaz — store'da data olmamalı (EMPTY_EXTRAS)
    expect(store.getState().markers).toEqual([]);
    expect(store.getState().routeLines).toEqual([]);
  });

  it('POZİTİF: seçim SSR (en) — İngilizce sheet + MapView YOK', () => {
    const html = renderToStaticMarkup(
      createElement(RouteBuilderClient, {
        sites: SITES,
        lang: 'en',
        citySlug: 'iznik',
        center: CENTER,
        zoom: 15,
        approximate: false,
        cityMarkers: CITY_MARKERS,
        embedded: { store: createMapExtrasStore(), onClose: vi.fn() },
      }),
    );
    expect(html).toContain('Create your route');
    expect(html).toContain('Create route');
    expect(html).not.toContain('route-builder-flow__map');
  });
});

describe('oturum aşaması — render-prop ile tek haritaya mapProps birleşimi', () => {
  function renderSession(session: NavigatorSession): string {
    return renderToStaticMarkup(
      createElement(RouteBuilderSessionView, {
        citySlug: 'iznik',
        lang: 'tr',
        center: CENTER,
        zoom: 15,
        approximate: false,
        cityMarkers: CITY_MARKERS,
        session,
        onExit: () => undefined,
      }),
    );
  }

  it('POZİTİF: start VAR → şehir markerları + durak markerları (rn-start YOK; userLocation mavi daire)', () => {
    const html = renderSession({
      stops: STOPS,
      transportMode: 'walking',
      start: { lat: 40.4395, lng: 29.7201 },
      locationFallback: false,
    });
    // rn-start marker'ı kaldırıldı: start noktası userLocation (mavi daire) ile gösterilir
    const ids = attr(html, 'data-markers') as string[];
    expect(ids).toEqual([
      'site:ayasofya',
      'rn-stop-s1',
      'rn-stop-s2',
    ]);
    // start var → userLocation sentetik olarak gelir (mavi daire)
    const ul = attr(html, 'data-user-location') as { position: { lat: number; lng: number } } | null;
    expect(ul).not.toBeNull();
    if (ul) expect(ul.position).toEqual({ lat: 40.4395, lng: 29.7201 });
    // Navigator paneli de render edilir (SSR: loading durumu)
    expect(html).toContain('Rota hesaplanıyor');
  });

  it('POZİTİF: cityModels hem seçimde hem oturumda MapView’e aktarılır', () => {
    const fakeModel = {
      id: 'model-1',
      position: { lat: 40.44, lng: 29.72 },
      glbUrl: 'https://cdn.example.com/m.glb' as const,
      fileChecksum: 'a'.repeat(64),
      posterUrl: 'https://cdn.example.com/p.webp' as const,
      posterFileChecksum: 'b'.repeat(64),
      rotation: { x: 0, y: 0, z: 0 },
      scale: 1,
      altitudeOffset: 0,
      minZoom: 14,
      maxZoom: 20,
    };

    const selectionHtml = renderToStaticMarkup(
      createElement(RouteBuilderClient, {
        sites: SITES,
        lang: 'tr',
        citySlug: 'iznik',
        center: CENTER,
        zoom: 15,
        approximate: false,
        cityMarkers: CITY_MARKERS,
        cityModels: [fakeModel],
      }),
    );
    expect(attr(selectionHtml, 'data-models')).toEqual(['model-1']);

    const sessionHtml = renderToStaticMarkup(
      createElement(RouteBuilderSessionView, {
        citySlug: 'iznik',
        lang: 'tr',
        center: CENTER,
        zoom: 15,
        approximate: false,
        cityMarkers: CITY_MARKERS,
        cityModels: [fakeModel],
        session: {
          stops: STOPS,
          transportMode: 'walking',
          locationFallback: false,
        },
        onExit: () => undefined,
      }),
    );
    expect(attr(sessionHtml, 'data-models')).toEqual(['model-1']);
  });
});

describe('mergeRouteMarkers — rota durakları ile şehir markerlarının çakışma yönetimi', () => {
  const ALL_CITY_MARKERS: readonly MapMarkerData[] = [
    {
      id: 'site:ayasofya',
      position: { lat: 40.44, lng: 29.72 },
      title: 'Ayasofya',
      kind: 'site',
      icon: 'site',
      metadata: { targetPath: '/iznik/eser/ayasofya' },
    },
    {
      id: 'site:yesil-cami',
      position: { lat: 40.441, lng: 29.721 },
      title: 'Yeşil Cami',
      kind: 'site',
      icon: 'site',
      metadata: { targetPath: '/iznik/eser/yesil-cami' },
    },
    {
      id: 'site:roma-tiyatrosu',
      position: { lat: 40.438, lng: 29.718 },
      title: 'Roma Tiyatrosu',
      kind: 'site',
      icon: 'site',
      metadata: { targetPath: '/iznik/eser/roma-tiyatrosu' },
    },
    {
      id: 'place:cinar-cafe',
      position: { lat: 40.439, lng: 29.719 },
      title: 'Çınar Cafe',
      kind: 'place',
      icon: 'cafe',
      metadata: { targetPath: '/iznik/mola' },
    },
    {
      id: 'place:kofteci',
      position: { lat: 40.442, lng: 29.722 },
      title: 'Köfteci',
      kind: 'place',
      icon: 'restaurant',
      metadata: { targetPath: '/iznik/yemek' },
    },
    {
      id: 'photo:0',
      position: { lat: 40.443, lng: 29.723 },
      title: 'Fotoğraf Noktası',
      kind: 'photo_point',
      icon: 'photo_point',
      metadata: {},
    },
  ];

  const NAV_MARKERS: readonly MapMarkerData[] = [
    {
      id: 'rn-start',
      position: { lat: 40.435, lng: 29.715 },
      title: 'Başlangıç',
      kind: 'place',
      metadata: {},
    },
    {
      id: 'rn-stop-ayasofya',
      position: { lat: 40.44, lng: 29.72 },
      title: 'Ayasofya',
      kind: 'site',
      icon: 'site',
      metadata: {},
    },
    {
      id: 'rn-stop-yesil-cami',
      position: { lat: 40.441, lng: 29.721 },
      title: 'Yeşil Cami',
      kind: 'site',
      icon: 'site',
      metadata: {},
    },
  ];

  it('POZİTİF: seçilen durakların duplicate şehir markerları elenir, diğer tüm tarihi eserler/kafeler/restoranlar simgeleriyle korunur', () => {
    const merged = mergeRouteMarkers(ALL_CITY_MARKERS, NAV_MARKERS);
    const ids = merged.map((m) => m.id);

    // Seçilmeyen tarihi eser, kafe, restoran, foto noktası KORUNDU
    expect(ids).toContain('site:roma-tiyatrosu');
    expect(ids).toContain('place:cinar-cafe');
    expect(ids).toContain('place:kofteci');
    expect(ids).toContain('photo:0');

    // Seçilen durakların duplicate site:* kayıtları elendi
    expect(ids).not.toContain('site:ayasofya');
    expect(ids).not.toContain('site:yesil-cami');

    // Rota durakları ve başlangıç eklendi
    expect(ids).toContain('rn-start');
    expect(ids).toContain('rn-stop-ayasofya');
    expect(ids).toContain('rn-stop-yesil-cami');

    // Rota durağı şehir markerındaki metadata targetPath'ini devralır
    const stopAyasofya = merged.find((m) => m.id === 'rn-stop-ayasofya');
    expect(stopAyasofya?.metadata.targetPath).toBe('/iznik/eser/ayasofya');
  });
});

describe('toNavigatorStops — Navigator durağı üretimi (fail-closed)', () => {
  const SITES_ALL = [
    { slug: 'a', name: 'A', lat: 40.44, lng: 29.72 },
    { slug: 'b', name: 'B', lat: 40.45, lng: 29.73 },
    // Geçersiz koordinat → seçilse bile durak OLAMAZ
    { slug: 'bad', name: 'Bad', lat: Number.NaN, lng: 29.72 },
    { slug: 'nocoord', name: 'NoCoord' },
  ];

  it('POZİTİF: yalnız seçili + geçerli koordinatlı eserler Navigator durağı olur', () => {
    const stops = toNavigatorStops(SITES_ALL, new Set(['a', 'b', 'bad', 'nocoord']));
    expect(stops).toEqual([
      { id: 'a', name: 'A', lat: 40.44, lng: 29.72 },
      { id: 'b', name: 'B', lat: 40.45, lng: 29.73 },
    ]);
  });

  it('NEGATİF: seçim yok → boş dizi; bozuk koordinat tek başına ATLANIR', () => {
    expect(toNavigatorStops(SITES_ALL, new Set())).toEqual([]);
    expect(toNavigatorStops(SITES_ALL, new Set(['bad']))).toEqual([]);
  });

  it('POZİTİF: durak sırası `sites` DİZİ sırasıdır — seçim (Set) sırası DEĞİL (sıralama UI’ı kapsam dışı; mevcut davranış)', () => {
    // Set giriş sırası ters çevrilse bile duraklar sites sırasını izler.
    const stops = toNavigatorStops(SITES_ALL, new Set(['b', 'a']));
    expect(stops.map((s) => s.id)).toEqual(['a', 'b']);
  });
});

describe('normalizeUserRouteName — geçici rota adı doğrulaması (fail-closed)', () => {
  it('POZİTİF: geçerli ad döner (trim uygulanır)', () => {
    expect(normalizeUserRouteName('  Surlar Turu  ')).toBe('Surlar Turu');
  });

  it('POZİTİF: tam 60 karakter geçerli (üst sınır dahil)', () => {
    const name60 = 'a'.repeat(60);
    expect(normalizeUserRouteName(name60)).toBe(name60);
    expect(USER_ROUTE_NAME_MAX_LENGTH).toBe(60);
  });

  it('NEGATİF: boş / yalnız boşluk → null', () => {
    expect(normalizeUserRouteName('')).toBeNull();
    expect(normalizeUserRouteName('   \t\n  ')).toBeNull();
  });

  it('NEGATİF: 61+ karakter → null (üst sınır IHLAAL edilmez)', () => {
    expect(normalizeUserRouteName('a'.repeat(61))).toBeNull();
    expect(normalizeUserRouteName('a'.repeat(1000))).toBeNull();
  });
});

describe('geçici rota kaydetme — sheet paneli (yalnız embedded + onSaveRoute)', () => {
  function renderEmbeddedSheet(withSave: boolean): string {
    return renderToStaticMarkup(
      createElement(RouteBuilderClient, {
        sites: SITES,
        lang: 'tr',
        citySlug: 'iznik',
        center: CENTER,
        zoom: 15,
        approximate: false,
        cityMarkers: CITY_MARKERS,
        embedded: {
          store: createMapExtrasStore(),
          onClose: vi.fn(),
          ...(withSave
            ? { onSaveRoute: vi.fn<(draft: UserRouteDraft) => void>() }
            : {}),
        },
      }),
    );
  }

  it('POZİTİF: onSaveRoute VAR → "Rotayı Kaydet" + ad alanı (maxLength=60) + oturum ipucu render edilir', () => {
    const html = renderEmbeddedSheet(true);
    expect(html).toContain('Rotayı Kaydet');
    expect(html).toContain('Rota adı');
    expect(html).toContain('maxLength="60"');
    expect(html).toContain('yalnız bu sayfa oturumunda bellekte tutulur');
    // Başlangıçta ad boş → kaydet butonu devre dışı (fail-closed UX)
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Rotayı Kaydet<\/button>/);
  });

  it('NEGATİF: onSaveRoute YOK (standalone) → kaydetme yüzeyi render EDİLMEZ', () => {
    const html = renderEmbeddedSheet(false);
    expect(html).not.toContain('Rotayı Kaydet');
    expect(html).not.toContain('route-builder__save');
  });

  it('POZİTİF: sheet kontrollü savePanel — geçerli ad → kaydet butonu aktif; GPS ipucu YOK (kaydetme konum istemez)', () => {
    const html = renderToStaticMarkup(
      createElement(RouteBuilderSelectionSheet, {
        lang: 'tr',
        sites: SITES,
        selected: new Set(['s1', 's2']),
        transport: 'walking',
        locating: false,
        approximate: false,
        canNavigate: true,
        validStopsCount: 2,
        minStops: 2,
        maxStops: 25,
        onToggle: vi.fn(),
        onTransportChange: vi.fn(),
        onNavigate: vi.fn(),
        onClear: vi.fn(),
        onClose: vi.fn(),
        savePanel: {
          name: 'Surlar Turu',
          onNameChange: vi.fn(),
          maxLength: USER_ROUTE_NAME_MAX_LENGTH,
          canSave: true,
          onSave: vi.fn(),
        },
      }),
    );
    expect(html).toContain('value="Surlar Turu"');
    expect(html).toMatch(/<button[^>]*>Rotayı Kaydet<\/button>/);
    // Kaydetme akışı GPS içermez — kaydet panelinde konum metni YOK
    expect(html).not.toContain('Konum alınıyor');
  });

  it('POZİTİF: sheet savePanel (en) — İngilizce etiketler', () => {
    const html = renderToStaticMarkup(
      createElement(RouteBuilderSelectionSheet, {
        lang: 'en',
        sites: SITES,
        selected: new Set(['s1']),
        transport: 'walking',
        locating: false,
        approximate: false,
        canNavigate: false,
        validStopsCount: 1,
        minStops: 2,
        maxStops: 25,
        onToggle: vi.fn(),
        onTransportChange: vi.fn(),
        onNavigate: vi.fn(),
        onClear: vi.fn(),
        onClose: vi.fn(),
        savePanel: {
          name: 'Walls Tour',
          onNameChange: vi.fn(),
          maxLength: USER_ROUTE_NAME_MAX_LENGTH,
          canSave: false,
          onSave: vi.fn(),
        },
      }),
    );
    expect(html).toContain('Save route');
    expect(html).toContain('Route name');
    expect(html).toContain('cleared when you refresh the page');
  });
});

describe('kaynak taraması — geçici rota akışı §16.2 storage yasağı (yeni yüzeyler)', () => {
  // Yorumlar ayıklanır — yalnızca GERÇEK kod kullanımı ihlal sayılır.
  function stripComments(source: string): string {
    return source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:'"])\/\/[^\n]*/g, '$1');
  }

  const FILES = [
    'src/components/route-builder/RouteBuilderSelectionSheet.tsx',
    'src/components/routes/UserRouteList.tsx',
    'src/components/CityOverlayHost.tsx',
    'src/components/routes/RoutesOverlaySection.tsx',
  ] as const;

  for (const file of FILES) {
    it(`NEGATİF: ${file} — rota verisi storage/URL yüzeylerine YAZILMAZ + HTML enjeksiyon yüzeyi yok`, () => {
      const source = stripComments(
        readFileSync(resolve(process.cwd(), file), 'utf8'),
      );
      expect(source).not.toContain('localStorage');
      expect(source).not.toContain('sessionStorage');
      expect(source).not.toContain('document.cookie');
      expect(source).not.toContain('history.pushState');
      expect(source).not.toContain('history.replaceState');
      expect(source).not.toContain('URLSearchParams');
      expect(source).not.toContain('dangerouslySetInnerHTML');
    });
  }
});
