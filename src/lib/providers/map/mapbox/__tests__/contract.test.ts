import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Mapbox adapter KONTRAT tip uyumu (spec §15.2) — derleme zamanı garantisi.
 * `npx tsc --noEmit` bu dosyayı kontrol eder: adapter MapProvider kontratını
 * uygulamadığında build KIRILIR. (mapbox-gl mock'u runtime testlerinde.)
 */
import type { MapProvider } from '@/lib/providers/types';
import { createMapboxMapProvider } from '@/lib/providers/map/mapbox/mapbox-adapter';

// ─── Minimal DOM stub (contract test runtime createMap için) ───
class FakeElement {
  tagName: string;
  className = '';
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
  get textContent(): string {
    return this.attributes.get('textContent') ?? '';
  }
  set textContent(value: string) {
    this.attributes.set('textContent', value);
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

// mapbox-gl mock
const { mapboxglMock } = vi.hoisted(() => {
  const mapInstance = {
    on: vi.fn(),
    once: vi.fn((event: string, cb: (e?: unknown) => void) => {
      if (event === 'load') setTimeout(() => cb(), 0);
    }),
    getZoom: vi.fn(() => 14),
    getBearing: vi.fn(() => 0),
    getPitch: vi.fn(() => 0),
    getStyle: vi.fn(() => ({ name: 'standard' })),
    setStyle: vi.fn(),
    remove: vi.fn(),
    easeTo: vi.fn(),
    flyTo: vi.fn(),
    fitBounds: vi.fn(),
    addLayer: vi.fn(),
    getLayer: vi.fn(() => undefined),
    removeLayer: vi.fn(),
    addSource: vi.fn(),
    getSource: vi.fn(() => undefined),
    removeSource: vi.fn(),
    setLayoutProperty: vi.fn(),
  };

  const mapboxglMock = {
    accessToken: '',
    workerUrl: '',
    Map: vi.fn().mockImplementation(function () {
      return mapInstance;
    }),
    Marker: vi.fn().mockImplementation(function () {
      return {
        setLngLat: vi.fn().mockReturnThis(),
        addTo: vi.fn().mockReturnThis(),
        remove: vi.fn(),
      };
    }),
    LngLatBounds: vi.fn().mockImplementation(() => ({})),
  };
  return { mapboxglMock };
});

vi.mock('mapbox-gl/dist/mapbox-gl-csp', () => ({
  default: mapboxglMock,
}));
vi.mock('mapbox-gl/dist/mapbox-gl.css', () => ({}));

vi.stubEnv('NEXT_PUBLIC_MAPBOX_PUBLIC_TOKEN', 'pk.test-token');

const typeCheck: MapProvider = createMapboxMapProvider();
// providerId sabiti — MapLibre adapter'ı 'maplibre' dönecektir.
expect(typeCheck.providerId).toBe('mapbox');

describe('mapbox adapter kontrat uyumu', () => {
  it('createMap imzası kontratla uyumlu (derleme zamanı + runtime sabiti)', () => {
    expect(typeof typeCheck.createMap).toBe('function');
  });

  it('MapHandle setStyle metodu kontratla uyumlu (fonksiyon tipi)', async () => {
    // Runtime: setStyle'in fonksiyon olduğunu ve MapStyleId parametresi aldığını doğrula
    const provider = createMapboxMapProvider();
    const container = document.createElement('div');
    const handle = await provider.createMap(container, {
      center: { lat: 40.43, lng: 29.72 },
      zoom: 14,
      styleId: 'standard',
      lang: 'tr',
    });

    expect(typeof handle.setStyle).toBe('function');
    expect(handle.setStyle.length).toBe(1); // bir parametre alır

    handle.destroy();
  });
});
