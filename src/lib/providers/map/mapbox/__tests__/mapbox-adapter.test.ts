import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Mapbox adapter runtime testleri (spec §11.1–11.2, §15.2).
 * mapbox-gl CSP build (`mapbox-gl/dist/mapbox-gl-csp`) MOCK'lanır (node
 * ortamında WebGL yok); adapter DAVRANIŞI (marker DOM güvenliği, CDN
 * allowlist, token fail-closed, CSP worker URL) doğrulanır.
 */

const { mapInstance, markerInstances, MapboxMarker, mapboxglMock, modelLayerHandles, createProceduralCubeLayerMock } = vi.hoisted(() => {
  const markerInstances: Array<{
    element: HTMLElement;
    lngLat: { lng: number; lat: number };
    removed: boolean;
  }> = [];
  const modelLayers = new Map<string, unknown>();
  const modelLayerHandles: Array<{ dispose: ReturnType<typeof vi.fn> }> = [];

  const mapInstance = {
    _zoom: 14,
    _pitch: 0,
    on: vi.fn(),
    once: vi.fn((event: string, cb: (e?: unknown) => void) => {
      if (event === 'load') setTimeout(() => cb(), 0);
    }),
    getZoom(): number {
      return mapInstance._zoom;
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
    setLayoutProperty: vi.fn(),
    remove: vi.fn(),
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

  const createProceduralCubeLayerMock = vi.fn(({ id }: { id: string }) => {
    const dispose = vi.fn();
    const handle = {
      layer: { id, type: 'custom' as const, render: vi.fn() },
      dispose,
    };
    modelLayerHandles.push(handle);
    return handle;
  });

  return {
    mapInstance,
    markerInstances,
    MapboxMarker,
    mapboxglMock,
    modelLayerHandles,
    createProceduralCubeLayerMock,
  };
});

vi.mock('mapbox-gl/dist/mapbox-gl-csp', () => ({
  default: mapboxglMock,
}));

vi.mock('@/lib/providers/map/mapbox/procedural-cube-layer', () => ({
  createProceduralCubeLayer: createProceduralCubeLayerMock,
  isProceduralTestCubePlacement: (placement: { category?: string }) => placement.category === 'test',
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
  style: Record<string, string> = {};
  parent: FakeElement | null = null;

  constructor(tagName: string) {
    this.tagName = tagName;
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
  modelLayerHandles.length = 0;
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
    expect(createProceduralCubeLayerMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    const entry = markerInstances.find((m) => m.element.dataset.modelId === 'm1');
    expect(entry).toBeDefined();
    expect(entry!.element.dataset.modelVisibility).toBe('hidden'); // zoom < minZoom

    handle.removeModel('m1');
    expect(entry!.removed).toBe(true);
    expect(modelLayerHandles).toHaveLength(0);
    handle.destroy();
  });

  it('POZİTİF: yalnız category=test validated placement procedural küp ekler', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);

    await handle.addModel({
      id: 'test-cube-default',
      position: { lat: 40.42930078757143, lng: 29.720230088519322 },
       glbUrl: validCdnUrl('/models/test-cube.glb') as `https://${string}`,
       fileChecksum: 'a'.repeat(64),
      category: 'test',
      rotation: { x: 0, y: 0, z: 0 },
      scale: 1,
      altitudeOffset: 0,
      minZoom: 12,
      maxZoom: 20,
    });

    expect(createProceduralCubeLayerMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'model-3d-test-cube-default',
        position: { lat: 40.42930078757143, lng: 29.720230088519322 },
        category: 'test',
      }),
    );
    expect(mapInstance.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'model-3d-test-cube-default', type: 'custom' }),
    );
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

  it('POZİTİF: NavigationControl (zoom+compass, visualizePitch) sağ alta eklenir', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, INIT);
    expect(mapboxglMock.NavigationControl).toHaveBeenCalledWith({ visualizePitch: true });
    expect(mapInstance.addControl).toHaveBeenCalledWith(expect.anything(), 'bottom-right');
    handle.destroy();
  });

  it('POZİTİF: pitch göstergesi kurulur, pitch event\'inde güncellenir, destroy\'da kaldırılır', async () => {
    const provider = createMapboxMapProvider();
    const handle = await provider.createMap(CONTAINER, { ...INIT, pitch: 30 });
    mapInstance._pitch = 30;

    // 'pitch' event handler'ı map.on ile kaydedildi mi?
    const pitchHandler = mapInstance.on.mock.calls.find(
      (call) => call[0] === 'pitch',
    )?.[1] as (() => void) | undefined;
    expect(pitchHandler).toBeDefined();

    const container = CONTAINER as unknown as FakeElement;
    const indicator = container.children.find((c) =>
      c.className.includes('map-pitch-indicator'),
    );
    expect(indicator).toBeDefined();

    // İlk değer: applyPitchState kurulumda çalışır (mock pitch 0 idi).
    expect(indicator!.textContent).toContain('0°');
    // Pitch event'i → gösterge güncellenir + pitched class'ı eklenir.
    pitchHandler!();
    expect(indicator!.textContent).toContain('30°');
    expect(container.className).toContain('map-canvas--pitched');

    handle.destroy();
    expect(container.children.includes(indicator!)).toBe(false);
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
});
