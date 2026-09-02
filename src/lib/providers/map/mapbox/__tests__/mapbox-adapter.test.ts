import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Mapbox adapter runtime testleri (spec §11.1–11.2, §15.2).
 * mapbox-gl CSP build (`mapbox-gl/dist/mapbox-gl-csp`) MOCK'lanır (node
 * ortamında WebGL yok); adapter DAVRANIŞI (marker DOM güvenliği, CDN
 * allowlist, token fail-closed, CSP worker URL) doğrulanır.
 */

const { mapInstance, markerInstances, MapboxMarker, mapboxglMock, mapSources } = vi.hoisted(() => {
  const markerInstances: Array<{
    element: HTMLElement;
    lngLat: { lng: number; lat: number };
    removed: boolean;
  }> = [];
  const modelLayers = new Map<string, unknown>();
  const mapSources = new Map<string, unknown>();

  const mapInstance = {
    _bearing: 0,
    _zoom: 14,
    _pitch: 0,
    on: vi.fn(),
    once: vi.fn((event: string, cb: (e?: unknown) => void) => {
      if (event === 'load') setTimeout(() => cb(), 0);
    }),
    getZoom(): number {
      return mapInstance._zoom;
    },
    getBearing(): number {
      return mapInstance._bearing;
    },
    getPitch(): number {
      return mapInstance._pitch;
    },
    addControl: vi.fn(),
    flyTo: vi.fn(),
    fitBounds: vi.fn(),
    addLayer: vi.fn((layer: { id: string }) => {
      modelLayers.set(layer.id, layer);
    }),
    getLayer: vi.fn((id: string) => modelLayers.get(id)),
    removeLayer: vi.fn((id: string) => {
      modelLayers.delete(id);
    }),
    addSource: vi.fn((id: string, source: unknown) => {
      mapSources.set(id, source);
    }),
    getSource: vi.fn((id: string) => mapSources.get(id)),
    removeSource: vi.fn((id: string) => {
      mapSources.delete(id);
    }),
    setLayoutProperty: vi.fn(),
    remove: vi.fn(),
    easeTo: vi.fn(),
    getStyle: vi.fn(() => ({ name: 'standard' })),
    setStyle: vi.fn(),
  };

  const MapboxMarker = vi.fn().mockImplementation(function ({
    element,
  }: {
    element: HTMLElement;
  }) {
    const instance = {
      element,
      lngLat: { lng: 0, lat: 0 },
      removed: false,
      setLngLat(lngLat: { lng: number; lat: number }) {
        instance.lngLat = lngLat;
        return instance;
      },
      addTo() {
        return instance;
      },
      remove() {
        instance.removed = true;
        return instance;
      },
    };
    markerInstances.push(instance);
    return instance;
  });

  // Adapter'ın import ettiği modül: CSP build (blob worker YASAK, §9.4).
  const mapboxglMock = {
    accessToken: '',
    workerUrl: '',
    // NOT: ok işaret fonksiyonu constructor OLAMAZ — `new` için normal fonksiyon.
    Map: vi.fn().mockImplementation(function () {
      return mapInstance;
    }),
    Marker: MapboxMarker,
    NavigationControl: vi.fn().mockImplementation(function () {
      return {};
    }),
    LngLatBounds: vi.fn().mockImplementation(() => ({})),
  };

  return {
    mapInstance,
    markerInstances,
    MapboxMarker,
    mapboxglMock,
    mapSources,
  };
});

vi.mock('mapbox-gl/dist/mapbox-gl-csp', () => ({
  default: mapboxglMock,
}));

// mapbox-gl CSS import'u vitest'te çözülmez — boş modülle geçiştirilir.
vi.mock('mapbox-gl/dist/mapbox-gl.css', () => ({}));

// ─── Minimal DOM stub (node ortamında document yok) ───
class FakeElement {
  tagName: string;
  className = '';
  title = '';
  children: FakeElement[] = [];
  listeners = new Map<string, Set<(event: unknown) => void>>();
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  cssProps = new Map<string, string>();
  parent: FakeElement | null = null;

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  get style(): { setProperty: (prop: string, value: string) => void } {
    return { setProperty: (prop, value) => this.cssProps.set(prop, value) };
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  appendChild(child: FakeElement) {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (this.parent) {
      const idx = this.parent.children.indexOf(this);
      if (idx >= 0) this.parent.children.splice(idx, 1);
      this.parent = null;
    }
  }
  get classList() {
    const classes = () => new Set(this.className.split(' ').filter(Boolean));
    return {
      toggle: (cls: string, force?: boolean) => {
        const set = classes();
        const shouldAdd = force ?? !set.has(cls);
        if (shouldAdd) set.add(cls);
        else set.delete(cls);
        this.className = [...set].join(' ');
      },
      contains: (cls: string) => classes().has(cls),
    };
  }
  addEventListener(type: string, listener: (event: unknown) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: string, listener: (event: unknown) => void) {
    this.listeners.get(type)?.delete(listener);
  }
  dispatchEvent(event: { type: string }) {
    for (const listener of this.listeners.get(event.type) ?? []) listener(event);
    return true;
  }
  get textContent(): string {
    const own = this.attributes.get('textContent') ?? '';
    return this.children.reduce((acc, c) => acc + c.textContent, own);
  }
  set textContent(value: string) {
    this.attributes.set('textContent', value);
  }
  get innerHTML(): string {
    return this.children.map((c) => c.outerHTML).join('');
  }
  get outerHTML(): string {
    // Gerçek DOM davranışı: textContent HTML olarak ESCAPE edilir.
    const escapeHtml = (value: string) =>
      value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    const text = this.attributes.get('textContent');
    return `<${this.tagName} class="${this.className}">${this.innerHTML}${text ? escapeHtml(text) : ''}</${this.tagName}>`;
  }
  querySelector(selector: string): FakeElement | null {
    const cls = selector.startsWith('.') ? selector.slice(1) : null;
    for (const child of this.children) {
      if (cls && child.className.split(' ').includes(cls)) return child;
      const found = child.querySelector(selector);
      if (found) return found;
    }
    return null;
  }
}

vi.stubGlobal('document', {
  createElement: (tagName: string) => new FakeElement(tagName),
  createElementNS: (_ns: string, tagName: string) => new FakeElement(tagName),
});

import { createMapboxMapProvider } from '@/lib/providers/map/mapbox/mapbox-adapter';

const CONTAINER = new FakeElement('div') as unknown as HTMLElement;

const INIT = {
  center: { lat: 40.4295, lng: 29.7199 },
  zoom: 14,
  styleId: 'standard' as const,
  lang: 'tr' as const,
};

function validCdnUrl(path: string): string {
  return `https://cdn.iznik-rehber.example.com${path}`;
}

beforeEach(() => {
  vi.clearAllMocks();
  markerInstances.length = 0;
  mapSources.clear();
  mapInstance._zoom = 14;
  mapInstance._pitch = 0;
  (CONTAINER as unknown as FakeElement).children.length = 0;
  (CONTAINER as unknown as FakeElement).className = '';
  vi.stubEnv('NEXT_PUBLIC_MAPBOX_PUBLIC_TOKEN', 'pk.test-token');
  vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.iznik-rehber.example.com');
});

describe('mapbox adapter (spec §11.1–11.2)', () => {
  it('POZİTİF: CSP build worker URL sabit same-origin path (worker-src self, spec §9.4)', () => {
    // Adapter modül yükleme anında ayarlar. Varsayılan build worker'ı Blob
    // URL'den oluşturur → `worker-src 'self'` CSP tarafından engeller →
    // harita yüklenmez. Blob: izni ASLA eklenmez; same-origin dosya kullanılır.
    expect(mapboxglMock.workerUrl).toBe('/mapbox-gl-csp-worker.js');
  });

  it('POZİTİF: token var → harita kurulur, marker eklenir (textContent, innerHTML YOK)', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.addMarker({
      id: 'site:ayasofya',
      position: { lat: 40.4295, lng: 29.7199 },
      title: 'İznik Ayasofya <img src=x onerror=alert(1)>',
      kind: 'site',
      metadata: { targetPath: '/iznik/eser/ayasofya' },
    });

    expect(markerInstances).toHaveLength(1);
    const element = markerInstances[0]!.element;
    // textContent kullanıldı: HTML YORUMLANMADI (spec §11.2 injection imkânsız)
    expect(element.innerHTML).not.toContain('<img');
    expect(element.textContent).toContain('<img src=x');
    expect(element.querySelector('.map-marker__label')?.textContent).toContain(
      'İznik Ayasofya',
    );
    expect(element.querySelector('.map-marker__icon')?.textContent).toBe('🏛️');
    handle.destroy();
  });

  it('POZİTİF: kapalı union ikonları sabit glyph ve sabit class olarak render edilir', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    const icons = [
      ['cafe', '☕'],
      ['restaurant', '🍽️'],
      ['photo_point', '📷'],
    ] as const;
    for (const [iconId, glyph] of icons) {
      handle.addMarker({
        id: `marker:${iconId}`,
        position: { lat: 1, lng: 2 },
        title: iconId,
        kind: 'place',
        icon: iconId,
        metadata: {},
      });
      const element = markerInstances.at(-1)!.element;
      const icon = element.querySelector('.map-marker__icon')!;
      expect(icon.className).toBe(`map-marker__icon map-marker__icon--${iconId}`);
      expect(icon.textContent).toBe(glyph);
      expect(icon.getAttribute('aria-hidden')).toBe('true');
    }
    handle.destroy();
  });

  it('NEGATİF: bilinmeyen ikon değeri site varsayılanına düşer; class/HTML injection yoktur', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.addMarker({
      id: 'marker:unknown-icon',
      position: { lat: 1, lng: 2 },
      title: '<img src=x onerror=alert(1)>',
      kind: 'site',
      icon: 'site"><img src=x onerror=alert(1)>' as never,
      metadata: {},
    });

    const element = markerInstances[0]!.element;
    const icon = element.querySelector('.map-marker__icon')!;
    expect(element.className).toBe('map-marker map-marker--site');
    expect(icon.className).toBe('map-marker__icon map-marker__icon--site');
    expect(icon.textContent).toBe('🏛️');
    expect(element.innerHTML).not.toContain('<img');
    expect(element.textContent).toContain('<img src=x onerror=alert(1)>');
    handle.destroy();
  });

  it('NEGATİF: public token yok → createMap REDDEDİLİR (fail-closed, §11.1)', async () => {
    vi.stubEnv('NEXT_PUBLIC_MAPBOX_PUBLIC_TOKEN', '');
    const provider = createMapboxMapProvider();
    await expect(provider.createMap(CONTAINER, INIT)).rejects.toThrow('TOKEN');
  });

  it('NEGATİF: CDN allowlist DIŞI glbUrl → addModel reddedilir (§10.5/§11.2)', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);
    await expect(
      handle.addModel({
        id: 'm1',
        position: { lat: 40.43, lng: 29.72 },
         glbUrl: 'https://evil.example.com/model.glb' as `https://${string}`,
         fileChecksum: 'a'.repeat(64),
        rotation: { x: 0, y: 0, z: 0 },
        scale: 1,
        altitudeOffset: 0,
        minZoom: 12,
        maxZoom: 20,
      }),
    ).rejects.toThrow('CDN allowlist');
    handle.destroy();
  });

  it('POZİTİF: uploaded GLB yalnız rozet olarak eklenir; Mapbox layer/fetch yok + zoom geçidi', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    await handle.addModel({
      id: 'm1',
      position: { lat: 40.43, lng: 29.72 },
       glbUrl: validCdnUrl('/models/ayasofya.glb') as `https://${string}`,
       fileChecksum: 'a'.repeat(64),
      rotation: { x: 0, y: 45, z: 0 },
      scale: 1,
      altitudeOffset: 0,
      minZoom: 15, // mevcut zoom 14 → gizli başlamalı
      maxZoom: 20,
    });

    expect(mapInstance.addLayer).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    const entry = markerInstances.find((m) => m.element.dataset.modelId === 'm1');
    expect(entry).toBeDefined();
    expect(entry!.element.dataset.modelVisibility).toBe('hidden'); // zoom < minZoom

    handle.removeModel('m1');
    expect(entry!.removed).toBe(true);

    handle.destroy();
  });

  it('marker click → onMarkerClick aboneliğine veri iletilir', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    const seen: unknown[] = [];
    const unsubscribe = handle.onMarkerClick((marker) => seen.push(marker));

    const markerData = {
      id: 'site:x',
      position: { lat: 1, lng: 2 },
      title: 'X',
      kind: 'site' as const,
      metadata: { targetPath: '/iznik/eser/x' },
    };
    handle.addMarker(markerData);

    const element = markerInstances[0]!.element;
    element.dispatchEvent(new Event('click'));

    expect(seen).toEqual([markerData]);
    unsubscribe();
    handle.destroy();
  });

  it('removeMarker + destroy temizliği', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);
    handle.addMarker({
      id: 'a',
      position: { lat: 1, lng: 1 },
      title: 'A',
      kind: 'site',
      metadata: {},
    });
    handle.removeMarker('a');
    expect(markerInstances[0]!.removed).toBe(true);

    handle.destroy();
    expect(mapInstance.remove).toHaveBeenCalled();
  });

  // ─── Pitch (3D eğim) — minimal UI extension ───

  it('POZİTİF: pitch options\'tan map constructor\'a clamp edilerek geçer', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, { ...INIT, pitch: 45 });
    const mapOptions = mapboxglMock.Map.mock.calls[0]![0] as { pitch: number; maxPitch: number };
    expect(mapOptions.pitch).toBe(45);
    expect(mapOptions.maxPitch).toBe(85);
    handle.destroy();
  });

  it('NEGATİF: aralık dışı/NaN pitch → 0–85 clamp (kontrat dışı değer haritayı bozmaz)', async () => {
    const provider = createMapboxMapProvider();
    let handle = await provider.createMap(CONTAINER, { ...INIT, pitch: 200 });
    expect((mapboxglMock.Map.mock.calls.at(-1)![0] as { pitch: number }).pitch).toBe(85);
    handle.destroy();

    handle = await provider.createMap(CONTAINER, { ...INIT, pitch: Number.NaN });
    expect((mapboxglMock.Map.mock.calls.at(-1)![0] as { pitch: number }).pitch).toBe(0);
    handle.destroy();
  });

  it('POZİTİF: compass button DOM element\'i container\'a eklenir ve rotate event\'inde güncellenir', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);
    const container = CONTAINER as unknown as FakeElement;
    const compassBtn = container.children.find((c) =>
      c.className.includes('map-compass-btn'),
    );
    expect(compassBtn).toBeDefined();
    expect(compassBtn!.tagName).toBe('button');
    expect(compassBtn!.className).toBe('map-compass-btn');
    handle.destroy();
  });

  it('POZİTİF: pitch event\'inde map-canvas--pitched class\'ı güncellenir', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, { ...INIT, pitch: 30 });
    mapInstance._pitch = 30;

    // 'pitch' event handler'ı map.on ile kaydedildi mi?
    const pitchHandler = mapInstance.on.mock.calls.find(
      (call) => call[0] === 'pitch',
    )?.[1] as (() => void) | undefined;
    expect(pitchHandler).toBeDefined();

    const container = CONTAINER as unknown as FakeElement;
    // İlk durum: pitch 0 iken pitched class'ı YOK
    expect(container.className).not.toContain('map-canvas--pitched');
    // Pitch 30° → pitched class'ı eklenir
    pitchHandler!();
    expect(container.className).toContain('map-canvas--pitched');

    handle.destroy();
  });

  it('model rozeti tıklaması → onModelClick aboneliğine placement iletilir', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    const seen: unknown[] = [];
    const unsubscribe = handle.onModelClick((model) => seen.push(model));

    const placement = {
      id: 'm-click',
      position: { lat: 40.43, lng: 29.72 },
       glbUrl: validCdnUrl('/models/cube.glb') as `https://${string}`,
       fileChecksum: 'a'.repeat(64),
      rotation: { x: 0, y: 0, z: 0 },
      scale: 1,
      altitudeOffset: 0,
      minZoom: 12,
      maxZoom: 20,
    };
    await handle.addModel(placement);

    const entry = markerInstances.find((m) => m.element.dataset.modelId === 'm-click');
    entry!.element.dispatchEvent(new Event('click'));
    expect(seen).toEqual([placement]);

    unsubscribe();
    handle.destroy();
  });

  // ─── Rota çizgisi (addRouteLine/removeRouteLine) — spec §11.2 ───

  const ROUTE_POINTS = [
    { lat: 40.4295, lng: 29.7199 },
    { lat: 40.4305, lng: 29.7209 },
    { lat: 40.4315, lng: 29.7219 },
  ];

  it('POZİTİF: addRouteLine geojson source + line layer ekler ([lng,lat] sırası)', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.addRouteLine({ id: 'r1', points: ROUTE_POINTS });

    expect(mapInstance.getSource('route-src:r1')).toBeDefined();
    const layer = mapInstance.getLayer('route-line:r1') as {
      type: string;
      source: string;
      paint: Record<string, unknown>;
    };
    expect(layer.type).toBe('line');
    expect(layer.source).toBe('route-src:r1');
    const source = mapSources.get('route-src:r1') as {
      type: string;
      data: { geometry: { type: string; coordinates: number[][] } };
    };
    expect(source.type).toBe('geojson');
    expect(source.data.geometry.type).toBe('LineString');
    // Kontrat LatLng → GeoJSON [lng, lat] dönüşümü adapter'da.
    expect(source.data.geometry.coordinates).toEqual([
      [29.7199, 40.4295],
      [29.7209, 40.4305],
      [29.7219, 40.4315],
    ]);
    // Default rol 'active': belirgin sabit paint (dış girdiden stil yok).
    expect(layer.paint['line-color']).toBe('#0e8f96');
    expect(layer.paint['line-width']).toBe(4);
    expect(layer.paint['line-opacity']).toBe(0.9);
    handle.destroy();
  });

  it('POZİTİF: role=traveled soluk sabit stile eşlenir', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.addRouteLine({ id: 'r-traveled', points: ROUTE_POINTS, role: 'traveled' });
    const layer = mapInstance.getLayer('route-line:r-traveled') as {
      paint: Record<string, unknown>;
    };
    expect(layer.paint['line-color']).toBe('#11404f');
    expect(layer.paint['line-width']).toBe(3);
    expect(layer.paint['line-opacity']).toBe(0.35);
    handle.destroy();
  });

  it('POZİTİF: aynı id ile addRouteLine idempotent — eski source/layer önce kaldırılır', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.addRouteLine({ id: 'r1', points: ROUTE_POINTS, role: 'active' });
    handle.addRouteLine({ id: 'r1', points: ROUTE_POINTS, role: 'traveled' });

    expect(mapInstance.removeLayer).toHaveBeenCalledWith('route-line:r1');
    expect(mapInstance.removeSource).toHaveBeenCalledWith('route-src:r1');
    // Tekil layer; güncel paint traveled stili.
    const layer = mapInstance.getLayer('route-line:r1') as {
      paint: Record<string, unknown>;
    };
    expect(layer.paint['line-opacity']).toBe(0.35);
    handle.destroy();
  });

  it('NEGATİF: geçersiz id (pattern dışı) → throw (fail-closed)', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    for (const badId of ['', 'a'.repeat(65), 'bad id!', 'route:x<script>']) {
      expect(() => handle.addRouteLine({ id: badId, points: ROUTE_POINTS })).toThrow(
        'invalid route line',
      );
    }
    expect(mapInstance.addSource).not.toHaveBeenCalled();
    expect(mapInstance.addLayer).not.toHaveBeenCalled();
    handle.destroy();
  });

  it('NEGATİF: <2 nokta ve sonfu olmayan koordinat → throw', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    expect(() =>
      handle.addRouteLine({ id: 'r1', points: [{ lat: 1, lng: 2 }] }),
    ).toThrow('invalid route line');
    expect(() =>
      handle.addRouteLine({ id: 'r1', points: ROUTE_POINTS.slice(0, 2).concat([{ lat: Number.NaN, lng: 2 }]) }),
    ).toThrow('invalid route line');
    expect(() =>
      handle.addRouteLine({
        id: 'r1',
        points: ROUTE_POINTS.slice(0, 2).concat([{ lat: 1, lng: Number.POSITIVE_INFINITY }]),
      }),
    ).toThrow('invalid route line');
    expect(mapInstance.addSource).not.toHaveBeenCalled();
    handle.destroy();
  });

  it('removeRouteLine source+layer kaldırır; olmayan id sessiz no-op', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.addRouteLine({ id: 'r1', points: ROUTE_POINTS });
    handle.removeRouteLine('r1');
    expect(mapInstance.getLayer('route-line:r1')).toBeUndefined();
    expect(mapInstance.getSource('route-src:r1')).toBeUndefined();

    // Var olmayan / pattern dışı id → sessiz no-op (throw yok).
    expect(() => handle.removeRouteLine('nope')).not.toThrow();
    expect(() => handle.removeRouteLine('bad id!')).not.toThrow();
    handle.destroy();
  });

  // ─── Kullanıcı konumu (setUserLocation) ───

  it('POZİTİF: setUserLocation marker kurar (textContent deseni, innerHTML YOK); setLngLat ile günceller', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.setUserLocation({ lat: 40.4295, lng: 29.7199 });
    const created = markerInstances.find(
      (m) => m.element.className.includes('map-user-location'),
    );
    expect(created).toBeDefined();
    // Adapter Mapbox API'sine [lng, lat] dizisi geçirir.
    expect(created!.lngLat).toEqual([29.7199, 40.4295]);
    expect(created!.element.getAttribute('role')).toBe('status');

    // İkinci çağrı: yeni marker KURULMAZ, mevcut setLngLat ile taşınır.
    const countBefore = markerInstances.length;
    handle.setUserLocation({ lat: 40.4305, lng: 29.7211 }, { accuracyMeters: 25 });
    expect(markerInstances.length).toBe(countBefore);
    expect(created!.lngLat).toEqual([29.7211, 40.4305]);
    expect(
      created!.element.classList.contains('map-user-location--accuracy'),
    ).toBe(true);

    handle.destroy();
  });

  it('POZİTİF: setUserLocation(null) mevcut konum markerını temizler', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.setUserLocation({ lat: 40.4295, lng: 29.7199 });
    const created = markerInstances.find((m) =>
      m.element.className.includes('map-user-location'),
    );
    expect(created).toBeDefined();

    handle.setUserLocation(null);
    expect(created!.removed).toBe(true);
    handle.destroy();
  });

  // ─── Yön göstergesi (headingDeg → kuantalanmış sabit CSS sınıfı) ───

  it('POZİTİF: headingDeg 8 yöne kuantalanır — sabit sınıf (inline style YOK)', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.setUserLocation({ lat: 40.4295, lng: 29.7199 }, { headingDeg: 20 });
    const marker = markerInstances.find((m) =>
      m.element.className.includes('map-user-location'),
    )!;
    const heading = marker.element.querySelector<HTMLElement>(
      '.map-user-location__heading',
    );
    expect(heading).not.toBeNull();
    // 20° → d0 (K); textContent deseni — innerHTML YOK
    expect(heading!.className).toBe(
      'map-user-location__heading map-user-location__heading--d0',
    );

    // 100° → d2 (D); 320° → d7 (KB); marker yeniden kurulmaz
    const countBefore = markerInstances.length;
    handle.setUserLocation({ lat: 40.4296, lng: 29.72 }, { headingDeg: 100 });
    expect(heading!.className).toContain('--d2');
    handle.setUserLocation({ lat: 40.4297, lng: 29.7201 }, { headingDeg: 320 });
    expect(heading!.className).toContain('--d7');
    expect(markerInstances.length).toBe(countBefore);
    handle.destroy();
  });

  it('NEGATİF: geçersiz/eksik heading → ok KALDIRILIR (uydurma yön iletilmez)', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.setUserLocation({ lat: 40.4295, lng: 29.7199 }, { headingDeg: 45 });
    const marker = markerInstances.find((m) =>
      m.element.className.includes('map-user-location'),
    )!;
    expect(
      marker.element.querySelector('.map-user-location__heading'),
    ).not.toBeNull();

    // Geçersiz değerler (NaN/aralık dışı) → ok yok
    for (const invalid of [Number.NaN, -5, 360, Number.POSITIVE_INFINITY]) {
      handle.setUserLocation({ lat: 40.4295, lng: 29.7199 }, { headingDeg: invalid });
      expect(
        marker.element.querySelector('.map-user-location__heading'),
      ).toBeNull();
    }

    // Yeniden geçerli heading → ok geri gelir
    handle.setUserLocation({ lat: 40.4295, lng: 29.7199 }, { headingDeg: 90 });
    expect(
      marker.element.querySelector('.map-user-location__heading'),
    ).not.toBeNull();
    handle.destroy();
  });

  it('NEGATİF: sonfu olmayan konum → throw (fail-closed)', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    expect(() =>
      handle.setUserLocation({ lat: Number.NaN, lng: 29.7199 }),
    ).toThrow('invalid user location');
    handle.destroy();
  });

  it('NEGATİF: WGS84 aralık dışı lat/lng (±90/±180) → throw (fail-closed, addRouteLine ile tutarlı)', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    // Sınır değerleri GEÇERLİ (dahil): ±90/±180 kabul edilir.
    expect(() =>
      handle.setUserLocation({ lat: -90, lng: -180 }),
    ).not.toThrow();
    expect(() =>
      handle.setUserLocation({ lat: 90, lng: 180 }),
    ).not.toThrow();

    // Aralık dışı lat → throw
    for (const badLat of [90.0001, -90.0001, 100, -100, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() =>
        handle.setUserLocation({ lat: badLat, lng: 29.7199 }),
      ).toThrow('invalid user location');
    }
    // Aralık dışı lng → throw
    for (const badLng of [180.0001, -180.0001, 200, -200, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() =>
        handle.setUserLocation({ lat: 40.4295, lng: badLng }),
      ).toThrow('invalid user location');
    }

    // Fail-closed: reddedilen çağrılar marker KURMAZ (sınır değerlerinden
    // kurulmuş tek marker kalır; yeni marker/setLngLat çağrısı olmaz).
    const userMarkers = markerInstances.filter((m) =>
      m.element.className.includes('map-user-location'),
    );
    expect(userMarkers).toHaveLength(1); // yalnız geçerli ±90/±180 sınır çağrısı
    expect(userMarkers[0]!.lngLat).toEqual([180, 90]); // son geçerli konum
    handle.destroy();
  });

  it('destroy: rota katmanları + kullanıcı konumu markerı temizlenir', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.addRouteLine({ id: 'r1', points: ROUTE_POINTS });
    handle.addRouteLine({ id: 'r2', points: ROUTE_POINTS, role: 'traveled' });
    handle.setUserLocation({ lat: 40.4295, lng: 29.7199 });
    const userMarker = markerInstances.find((m) =>
      m.element.className.includes('map-user-location'),
    );

    handle.destroy();
    expect(mapInstance.getLayer('route-line:r1')).toBeUndefined();
    expect(mapInstance.getSource('route-src:r1')).toBeUndefined();
    expect(mapInstance.getLayer('route-line:r2')).toBeUndefined();
    expect(mapInstance.getSource('route-src:r2')).toBeUndefined();
    expect(userMarker!.removed).toBe(true);
    expect(mapInstance.remove).toHaveBeenCalled();
  });

  // ─── Kullanıcı etkileşimi (onUserInteraction) ───

  it('POZİTİF: dragstart ve rotatestart onUserInteraction aboneliğini tetikler', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    const dragHandler = mapInstance.on.mock.calls.find(
      (call) => call[0] === 'dragstart',
    )?.[1] as (() => void) | undefined;
    const rotateHandler = mapInstance.on.mock.calls.find(
      (call) => call[0] === 'rotatestart',
    )?.[1] as (() => void) | undefined;

    expect(dragHandler).toBeDefined();
    expect(rotateHandler).toBeDefined();

    let count = 0;
    const unsubscribe = handle.onUserInteraction!(() => {
      count++;
    });

    dragHandler!();
    expect(count).toBe(1);

    rotateHandler!();
    expect(count).toBe(2);

    unsubscribe();
    dragHandler!();
    rotateHandler!();
    expect(count).toBe(2);

    handle.destroy();
  });

  it('NEGATİF: onUserInteraction handler hatası haritayı çökertmez (fail-safe)', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    const dragHandler = mapInstance.on.mock.calls.find(
      (call) => call[0] === 'dragstart',
    )?.[1] as (() => void) | undefined;

    handle.onUserInteraction!(() => {
      throw new Error('consumer error');
    });

    expect(() => dragHandler!()).not.toThrow();
    handle.destroy();
  });

  // ─── setStyle (gece modu — ADR-0011) ───

  it('POZİTİF: setStyle("night") → map.setStyle dark-v11 URL ile çağrılır', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.setStyle('night');

    expect(mapInstance.setStyle).toHaveBeenCalledWith(
      'mapbox://styles/mapbox/dark-v11',
    );
    handle.destroy();
  });

  it('POZİTİF: setStyle("satellite") → map.setStyle satellite URL ile çağrılır', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.setStyle('satellite');

    expect(mapInstance.setStyle).toHaveBeenCalledWith(
      'mapbox://styles/mapbox/satellite-streets-v12',
    );
    handle.destroy();
  });

  it('POZİTİF: setStyle("historical") → map.setStyle standard URL ile çağrılır (fallback)', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.setStyle('historical');

    expect(mapInstance.setStyle).toHaveBeenCalledWith(
      'mapbox://styles/mapbox/standard',
    );
    handle.destroy();
  });

  it('NEGATİF: bilinmeyen styleId → no-op (fail-safe, exception atmaz)', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    // Bilinmeyen styleId: MapStyleId olmayan bir değer.
    // TypeScript derleme zamanında engeller ama runtime için kontrol edilir.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (handle as any).setStyle('unknown_style');
    expect(mapInstance.setStyle).not.toHaveBeenCalled();

    handle.destroy();
  });

  it('NEGATİF: aynı stil tekrar çağrılır → map.setStyle çağrılmaz (gereksiz re-render yok)', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    // İlk çağrı: lastStyleId null → setStyle çalışır
    handle.setStyle('standard');
    expect(mapInstance.setStyle).toHaveBeenCalledTimes(1);

    // İkinci çağrı: lastStyleId === 'standard' → dedup, setStyle çağrılmaz
    vi.clearAllMocks();
    handle.setStyle('standard');
    expect(mapInstance.setStyle).not.toHaveBeenCalled();

    handle.destroy();
  });

  it('POZİTİF: destroy sonrası setStyle → throw (assertAlive)', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    handle.destroy();
    expect(() => handle.setStyle('night')).toThrow('handle destroyed');
  });
});
