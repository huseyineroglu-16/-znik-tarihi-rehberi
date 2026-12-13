'use client';

// mapbox-gl CSP build (spec §9.4 `worker-src 'self'` uyumu): varsayılan build
// Web Worker'ı Blob URL'den oluşturur ve CSP tarafından ENGELLENİR. CSP build
// worker'ı `mapboxgl.workerUrl` ile same-origin dosyadan yükler.
import mapboxgl from 'mapbox-gl/dist/mapbox-gl-csp';
import 'mapbox-gl/dist/mapbox-gl.css';
import type {
  BBox,
  LatLng,
  MapClickDetail,
  MapHandle,
  MapInitOptions,
  MapMarkerData,
  MapModelPlacement,
  MapProvider,
  MapStyleId,
  MarkerIconId,
  RouteLineData,
  RouteLineRole,
  Unsubscribe,
} from '@/lib/providers/types';
import { isAllowedCdnUrl } from '@/lib/seo/cdn-assets';

/** Kullanıcı kuzeyi — dönen pusula ibresi için 2° eşik (1° titreşim koruması). */
const NORTH_BEARING_THRESHOLD_DEG = 2;


/**
 * Mapbox GL JS MapProvider adapter'ı (spec §11.1–11.2, §15.2).
 *
 * SAHİPLİK/KURAL: `mapbox-gl` import'u (varsayılan build VE
 * `mapbox-gl/dist/mapbox-gl-csp` CSP build) PROJEDE YALNIZCA bu Mapbox
 * provider sınırında olabilir (MapLibre geçişine taşınabilirlik — spec §3.2;
 * statik tarama testi ile zorunlu kılınır). Domain/UI kodu yalnızca
 * MapProvider kontratına bağımlıdır.
 *
 * Güvenlik (spec §11.1–11.2):
 *  - Yalnızca PUBLIC token (NEXT_PUBLIC_MAPBOX_PUBLIC_TOKEN) kullanılır;
 *    secret token client'a ASLA girmez. Token yoksa harita açılmaz (fail-
 *    closed) → bileşen statik fallback gösterir.
 *  - Marker'lar yalnızca çağıranın (published API verisinden) verdiği
 *    MapMarkerData'dan oluşturulur; marker DOM'u textContent ile kurulur —
 *    innerHTML YOK → marker metadata'sına script injection IMKÂNSIZ (§11.2).
 *  - Uploaded GLB'ler Mapbox WebGL context'ine ASLA fetch/parse/render
 *    edilmez. Yalnızca CDN allowlist doğrulamasından sonra güvenli rozet/click
 *    girişi oluşturulur; gerçek model sandbox iframe'de açılır (§10.5/§11.2).
 *    Mapbox'taki tek 3D layer dış kaynak kullanmayan procedural test küpüdür.
 *  - Tile/style kaynakları Mapbox allowlist'inden (CSP connect-src
 *    api.mapbox.com — middleware tek nokta).
 *  - CSP build worker'ı: `workerUrl` SABİT same-origin path'tir
 *    (`/mapbox-gl-csp-worker.js`, public/ altında sunulur) — dış girdiden
 *    ASLA gelmez; `worker-src 'self'` (spec §9.4) altında izinlidir.
 *    Blob worker'a izin vermek için CSP'de blob: EKLENMEZ (YASAK).
 */

/**
 * Mapbox CSP build worker URL'si (modül seviyesinde, bir kez).
 *
 * GÜVENLİK NOTU: Değer sabit bir same-origin path'tir; kullanıcı/env girdisi
 * içermez. `scripts/copy-mapbox-worker.js` (postinstall) dosyayı
 * node_modules'dan public/'a kopyalar — sürüm drift'i olmaz.
 */
mapboxgl.workerUrl = '/mapbox-gl-csp-worker.js';

const STYLE_URLS: Record<MapStyleId, string> = {
  // Versiyonlu public stiller (spec §11.1 "harita stili güvenli kaynaktan").
  // Mapbox depreciation: 'mapbox/standard-v11' API'den KALDIRILDI (404
  // "Style not found" → 'error' event → MapView fallback). Güncel canonical
  // stil 'mapbox/standard'dır (200 OK doğrulandı); MapLibre geçişi aynı
  // MapStyleId kontratı arkasında kalır.
  standard: 'mapbox://styles/mapbox/standard',
  satellite: 'mapbox://styles/mapbox/satellite-streets-v12',
  // Tarihi stil (custom) içerik fazında env üzerinden eklenecek; o zamana
  // kadar güvenli fallback: standart stil (fail-safe, hata YOK).
  historical: 'mapbox://styles/mapbox/standard',
  // Gece modu: dark-v11. CSP api.mapbox.com izni yeterlidir (§11.1,
  // ADR-0011 Karar 5 — ek CSP gerekmez).
  night: 'mapbox://styles/mapbox/dark-v11',
};

interface MarkerEntry {
  readonly marker: mapboxgl.Marker;
  readonly element: HTMLElement;
  readonly data: MapMarkerData;
}

interface ModelEntry {
  readonly marker: mapboxgl.Marker;
  readonly element: HTMLElement;
  readonly placement: MapModelPlacement;
}

/** Pitch aralığı (derece) — mapbox/maplibre ortak üst sınırı 85. */
const MIN_PITCH = 0;
const MAX_PITCH = 85;

/**
 * Marker ikonları sabit ve provider içinde eşlenir. Dış girdiden URL, HTML
 * veya CSS sınıfı üretilmez (spec §11.2).
 */
const MARKER_ICON_GLYPHS: Readonly<Record<MarkerIconId, string>> = {
  site: '🏛️',
  cafe: '☕',
  restaurant: '🍽️',
  photo_point: '📷',
  // category icons
  mosque: '🕌',
  museum: '🏛️',
  tomb: '🪦',
  monument: '🗿',
  ruins: '🏚️',
  church: '⛪',
  hamam: '🛁',
  bridge: '🌉',
  tower: '🗼',
  fountain: '⛲',
  library: '📚',
  madrasa: '📖',
  bazaar: '🏪',
  castle: '🏰',
};

const MARKER_KIND_CLASSES: Readonly<Record<MapMarkerData['kind'], string>> = {
  site: 'site',
  place: 'place',
  photo_point: 'photo_point',
};

function resolveMarkerIcon(icon: MapMarkerData['icon']): MarkerIconId {
  if (typeof icon === 'string' && Object.hasOwn(MARKER_ICON_GLYPHS, icon)) {
    return icon as MarkerIconId;
  }
  return 'site';
}

function resolveMarkerKind(kind: MapMarkerData['kind']): string {
  if (typeof kind === 'string' && Object.hasOwn(MARKER_KIND_CLASSES, kind)) {
    return MARKER_KIND_CLASSES[kind as MapMarkerData['kind']];
  }
  return MARKER_KIND_CLASSES.site;
}

/** Kontrat dışı değerler haritayı bozmasın: sayı değilse/NaN ise 0, aksi halde clamp. */
function clampPitch(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return MIN_PITCH;
  return Math.min(MAX_PITCH, Math.max(MIN_PITCH, value));
}

/**
 * Rota çizgisi source/layer id üretimi. Girdi id'si önce
 * ROUTE_LINE_ID_PATTERN ile doğrulanır (fail-closed) — layer/source id
 * injection yüzeyi kapalıdır (spec §11.2; kontrat notu).
 */
const ROUTE_LINE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function routeSourceId(id: string): string {
  return `route-src:${id}`;
}

function routeLayerId(id: string): string {
  return `route-line:${id}`;
}

/**
 * Rota çizgisi sabit paint paleti (provider-agnostic RouteLineRole → Mapbox
 * paint). Mapbox layer paint property'leri inline style DEĞİLDİR; style engine
 * tarafından uygulanır ve CSP'yi (§9.4) ihlal etmez. Rol/renk verisi dış
 * girdiden sızdırılmaz — yalnızca kapalı union eşlenir.
 */
const ROUTE_LINE_PAINT: Readonly<
  Record<RouteLineRole, { color: string; width: number; opacity: number }>
> = {
  active: { color: '#0e8f96', width: 4, opacity: 0.9 },
  traveled: { color: '#11404f', width: 3, opacity: 0.35 },
};

/** RouteLineData savunma kontrolü: id pattern, ≥2 nokta, sonlu WGS84 koordinat. */
function isValidRouteLine(line: RouteLineData): boolean {
  if (typeof line.id !== 'string' || !ROUTE_LINE_ID_PATTERN.test(line.id)) {
    return false;
  }
  if (!Array.isArray(line.points) || line.points.length < 2) {
    return false;
  }
  for (const point of line.points) {
    if (
      !point ||
      typeof point.lat !== 'number' ||
      !Number.isFinite(point.lat) ||
      point.lat < -90 ||
      point.lat > 90 ||
      typeof point.lng !== 'number' ||
      !Number.isFinite(point.lng) ||
      point.lng < -180 ||
      point.lng > 180
    ) {
      return false;
    }
  }
  return true;
}

/** Public API verisi için Mapbox'a girmeden önce placement savunma kontrolü. */
function isValidModelPlacement(model: MapModelPlacement): boolean {
  return (
    /^[A-Za-z0-9:_-]{1,256}$/.test(model.id) &&
    Number.isFinite(model.position.lat) &&
    model.position.lat >= -90 &&
    model.position.lat <= 90 &&
    Number.isFinite(model.position.lng) &&
    model.position.lng >= -180 &&
    model.position.lng <= 180 &&
    Number.isFinite(model.rotation.x) &&
    Math.abs(model.rotation.x) <= 360 &&
    Number.isFinite(model.rotation.y) &&
    Math.abs(model.rotation.y) <= 360 &&
    Number.isFinite(model.rotation.z) &&
    Math.abs(model.rotation.z) <= 360 &&
    Number.isFinite(model.scale) &&
    model.scale > 0 &&
    model.scale <= 10_000 &&
    Number.isFinite(model.altitudeOffset) &&
    Math.abs(model.altitudeOffset) <= 10_000 &&
    Number.isInteger(model.minZoom) &&
    model.minZoom >= 0 &&
    model.minZoom <= 22 &&
    Number.isInteger(model.maxZoom) &&
    model.maxZoom >= 0 &&
    model.maxZoom <= 22 &&
    model.minZoom <= model.maxZoom
  );
}

export function createMapboxMapProvider(): MapProvider {
  return {
    providerId: 'mapbox',

    async createMap(
      container: HTMLElement,
      options: MapInitOptions,
    ): Promise<MapHandle> {
      const token = process.env.NEXT_PUBLIC_MAPBOX_PUBLIC_TOKEN;
      if (!token) {
        // Fail-closed: public token yoksa harita başlatılmaz.
        throw new Error('mapbox: NEXT_PUBLIC_MAPBOX_PUBLIC_TOKEN is not set');
      }
      mapboxgl.accessToken = token;

      const map = new mapboxgl.Map({
        container,
        style: STYLE_URLS[options.styleId] ?? STYLE_URLS.standard,
        center: [options.center.lng, options.center.lat],
        zoom: options.zoom,
        // 3D eğim (Google Earth benzeri): kullanıcı sağ-tık sürükleme veya
        // compass drag ile değiştirir (mapbox varsayılan etkileşimleri).
        pitch: clampPitch(options.pitch),
        maxPitch: MAX_PITCH,
        ...(options.minZoom !== undefined ? { minZoom: options.minZoom } : {}),
        ...(options.maxZoom !== undefined ? { maxZoom: options.maxZoom } : {}),
        ...(options.maxBounds
          ? {
              maxBounds: toLngLatBounds(options.maxBounds),
            }
          : {}),
        attributionControl: true,
});

      // Pusula butonu (sağ alt) — harita döndükçe ibre kuzeyi gösterir;
      // tıklandığında haritayı kuzeye döndürür. SVG createElementNS ile
      // kurulur (innerHTML YOK).
      const compassBtn = document.createElement('button');
      compassBtn.className = 'map-compass-btn';
      compassBtn.setAttribute('type', 'button');
      compassBtn.setAttribute('aria-label', 'Haritayı kuzeye yönlendir');
      compassBtn.title = 'Kuzey';
      const compassSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      compassSvg.setAttribute('viewBox', '0 0 48 48');
      compassSvg.setAttribute('aria-hidden', 'true');
      // Dış halka (ince gri çember)
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', '24');
      circle.setAttribute('cy', '24');
      circle.setAttribute('r', '21');
      circle.setAttribute('fill', 'none');
      circle.setAttribute('stroke', 'currentColor');
      circle.setAttribute('stroke-width', '1.5');
      circle.setAttribute('opacity', '0.35');
      compassSvg.appendChild(circle);
      // Kuzey ok (kırmızı üçgen) — always geometrically points north
      const northArrow = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      northArrow.setAttribute('points', '24,5 18,20 30,20');
      northArrow.setAttribute('fill', '#e53935');
      compassSvg.appendChild(northArrow);
      // Güney ok (gri üçgen)
      const southArrow = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      southArrow.setAttribute('points', '24,43 18,28 30,28');
      southArrow.setAttribute('fill', '#78848a');
      compassSvg.appendChild(southArrow);
      // Merkez nokta
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('cx', '24');
      dot.setAttribute('cy', '24');
      dot.setAttribute('r', '2.5');
      dot.setAttribute('fill', 'currentColor');
      compassSvg.appendChild(dot);
      compassBtn.appendChild(compassSvg);

      container.appendChild(compassBtn);
      compassBtn.addEventListener('click', () => {
        map.easeTo({ bearing: 0, pitch: 0, duration: 300 });
      });

      // Harita döndükçe pusula ibresini kuzey yönünde sabit tut:
      // harita bearing'i arttıkça pusula ters yönde döner (ibre kuzeyi göstersin).
      function updateCompass(): void {
        const bearing = map.getBearing();
        compassBtn.style.setProperty('--compass-rotate', `${-bearing}deg`);
      }
      map.on('rotate', updateCompass);
      map.on('moveend', updateCompass);
      updateCompass();

      // Tile/style hataları uygulamayı çökertmesin (konsola düşer).
      map.on('error', (err) => {
        console.error('[mapbox] map error', err?.error?.message ?? err);
      });

      const markers = new Map<string, MarkerEntry>();
      const models = new Map<string, ModelEntry>();
      const routes = new Map<string, RouteLineData>();
      let userLocationMarker: mapboxgl.Marker | null = null;
      let userLocationElement: HTMLElement | null = null;
      let userLocationHeadingElement: HTMLElement | null = null;
      const mapClickHandlers = new Set<(detail: MapClickDetail) => void>();
      const markerClickHandlers = new Set<(marker: MapMarkerData) => void>();
      const modelClickHandlers = new Set<(model: MapModelPlacement) => void>();
      const userInteractionHandlers = new Set<() => void>();
      let destroyed = false;
      let lastStyleId: MapStyleId | null = null;

      function triggerUserInteraction(): void {
        for (const handler of userInteractionHandlers) {
          try {
            handler();
          } catch {
            // Callback hataları haritayı düşürmez (fail-safe).
          }
        }
      }
      map.on('dragstart', triggerUserInteraction);
      map.on('rotatestart', triggerUserInteraction);

      function assertAlive(): void {
        if (destroyed) throw new Error('mapbox: map handle destroyed');
      }

      // Pitch efekti: marker'lara hafif yükselme (eğim 10° üstünde).
      function applyPitchState(): void {
        const pitch = Math.round(map.getPitch());
        container.classList.toggle('map-canvas--pitched', pitch > 10);
      }
      map.on('pitch', applyPitchState);
      applyPitchState();

      // Marker DOM'u: textContent + dataset — innerHTML ASLA kullanılmaz.
      function buildMarkerElement(data: MapMarkerData): HTMLElement {
        const element = document.createElement('div');
        const iconId = resolveMarkerIcon(data.icon);
        element.className = `map-marker map-marker--${resolveMarkerKind(data.kind)}`;
        element.dataset.markerId = data.id;
        element.dataset.markerKind = data.kind;
        element.title = data.title;
        element.setAttribute('role', 'button');
        element.setAttribute('tabindex', '0');
        const icon = document.createElement('span');
        icon.className = `map-marker__icon map-marker__icon--${iconId}`;
        icon.setAttribute('aria-hidden', 'true');

        if (data.iconUrl) {
          const img = document.createElement('img');
          img.src = data.iconUrl;
          img.alt = '';
          img.width = 32;
          img.height = 32;
          img.loading = 'lazy';
          img.className = 'map-marker__img';
          img.setAttribute('aria-hidden', 'true');
          img.addEventListener('error', () => { img.classList.add('map-marker__img--error'); });
          icon.appendChild(img);
        } else {
          icon.textContent = MARKER_ICON_GLYPHS[iconId];
        }

        element.appendChild(icon);
        // Metin ayrı child'a — CSS ::before rozetleri bozulmasın.
        const label = document.createElement('span');
        label.className = 'map-marker__label';
        label.textContent = data.title; // XSS yüzeyi yok (§11.2)
        element.appendChild(label);
        element.addEventListener('click', (event) => {
          event.stopPropagation();
          for (const handler of markerClickHandlers) handler(data);
        });
        element.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            for (const handler of markerClickHandlers) handler(data);
          }
        });
        return element;
      }

      function buildModelElement(placement: MapModelPlacement): HTMLElement {
        const element = document.createElement('div');
        element.className = 'map-marker map-marker--model';
        element.dataset.modelId = placement.id;
        element.setAttribute('role', 'button');
        element.setAttribute('tabindex', '0');
        element.title = '3D';
        const label = document.createElement('span');
        label.className = 'map-marker__label';
        label.textContent = placement.title ?? '3D';
        element.appendChild(label);
        // Rozet tıklaması → bileşen katmanı viewer açar (§11.2; tıklama
        // yalnızca önceden verilmiş placement nesnesini geri iletir).
        element.addEventListener('click', (event) => {
          event.stopPropagation();
          for (const handler of modelClickHandlers) handler(placement);
        });
        element.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            for (const handler of modelClickHandlers) handler(placement);
          }
        });
        return element;
      }

      function applyModelZoomVisibility(): void {
        const zoom = map.getZoom();
        for (const entry of models.values()) {
          const visible =
            zoom >= entry.placement.minZoom && zoom <= entry.placement.maxZoom;
          entry.element.dataset.modelVisibility = visible ? 'visible' : 'hidden';
        }
      }
      map.on('zoom', applyModelZoomVisibility);

      map.on('click', (event) => {
        const detail: MapClickDetail = {
          position: { lat: event.lngLat.lat, lng: event.lngLat.lng },
        };
        for (const handler of mapClickHandlers) handler(detail);
      });

      await new Promise<void>((resolve, reject) => {
        map.once('load', () => resolve());
        map.once('error', (err) => reject(new Error(err?.error?.message ?? 'mapbox load failed')));
        // Ağ tamamen kapalıysa sonsuz bekleme olmasın.
        setTimeout(() => resolve(), 15_000);
      });
      assertAlive();

      function applyRouteToMap(line: RouteLineData): void {
        const role: RouteLineRole = line.role === 'traveled' ? 'traveled' : 'active';
        const paint = ROUTE_LINE_PAINT[role];
        map.addSource(routeSourceId(line.id), {
          type: 'geojson',
          // GeoJSON koordinat sırası [lng, lat] — kontrat LatLng'ten
          // dönüşüm adapter sorumluluğunda.
          data: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: line.points.map((p) => [p.lng, p.lat]),
            },
          },
        });
        map.addLayer({
          id: routeLayerId(line.id),
          type: 'line',
          source: routeSourceId(line.id),
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': paint.color,
            'line-width': paint.width,
            'line-opacity': paint.opacity,
          },
        });
      }

      // map.setStyle() tüm özel GeoJSON source/layer'larını siler; yeni stil
      // yüklendiğinde etkin rota çizgileri otomatik olarak geri eklenir.
      map.on('style.load', () => {
        if (destroyed) return;
        for (const line of routes.values()) {
          if (typeof map.getSource === 'function' && map.getSource(routeSourceId(line.id))) {
            continue;
          }
          try {
            applyRouteToMap(line);
          } catch {
            // Stil geçişi sırasında ara hata haritayı düşürmez (fail-safe).
          }
        }
      });

      function removeRouteFromMap(id: string): void {
        const layerId = routeLayerId(id);
        const sourceId = routeSourceId(id);
        try {
          if (typeof map.getLayer === 'function' && map.getLayer(layerId)) {
            map.removeLayer(layerId);
          }
        } finally {
          if (typeof map.getSource === 'function' && map.getSource(sourceId)) {
            map.removeSource(sourceId);
          }
          routes.delete(id);
        }
      }

      function removeUserLocationMarker(): void {
        if (userLocationMarker) {
          userLocationMarker.remove();
          userLocationMarker = null;
          userLocationElement = null;
          // Ok çocuğu marker DOM'uyla birlikte yok olur; referans sıfırlanır.
          userLocationHeadingElement = null;
        }
      }

      return {
flyTo(center: LatLng, zoom: number, pitch?: number): void {
  assertAlive();
  map.flyTo({
    center: [center.lng, center.lat],
    zoom,
    ...(pitch !== undefined ? { pitch } : {}),
  });
},

        fitBounds(bbox: BBox, paddingPx = 40): void {
          assertAlive();
          map.fitBounds(toLngLatBounds(bbox), { padding: paddingPx });
        },

        addMarker(markerData: MapMarkerData): void {
          assertAlive();
          const existing = markers.get(markerData.id);
          if (existing) {
            existing.marker.remove();
            markers.delete(markerData.id);
          }
          const element = buildMarkerElement(markerData);
          const marker = new mapboxgl.Marker({ element })
            .setLngLat([markerData.position.lng, markerData.position.lat])
            .addTo(map);
          markers.set(markerData.id, { marker, element, data: markerData });
        },

        removeMarker(markerId: string): void {
          const entry = markers.get(markerId);
          if (!entry) return;
          entry.marker.remove();
          markers.delete(markerId);
        },

        async addModel(model: MapModelPlacement): Promise<void> {
          assertAlive();
          if (!isValidModelPlacement(model)) {
            throw new Error('mapbox: invalid model placement');
          }
          if (!isAllowedCdnUrl(model.glbUrl)) {
            throw new Error('mapbox: model glbUrl is outside CDN allowlist');
          }
          if (model.lowGlbUrl && !isAllowedCdnUrl(model.lowGlbUrl)) {
            throw new Error('mapbox: model lowGlbUrl is outside CDN allowlist');
          }
          const existing = models.get(model.id);
          if (existing) {
            existing.marker.remove();
            models.delete(model.id);
          }
          const element = buildModelElement(model);
          const marker = new mapboxgl.Marker({ element })
            .setLngLat([model.position.lng, model.position.lat])
            .addTo(map);
          models.set(model.id, { marker, element, placement: model });
          applyModelZoomVisibility();
        },

        removeModel(modelId: string): void {
          const entry = models.get(modelId);
          if (!entry) return;
          entry.marker.remove();
          models.delete(modelId);
        },

        onMapClick(handler: (detail: MapClickDetail) => void): Unsubscribe {
          mapClickHandlers.add(handler);
          return () => mapClickHandlers.delete(handler);
        },

        onMarkerClick(handler: (marker: MapMarkerData) => void): Unsubscribe {
          markerClickHandlers.add(handler);
          return () => markerClickHandlers.delete(handler);
        },

        onModelClick(handler: (model: MapModelPlacement) => void): Unsubscribe {
          modelClickHandlers.add(handler);
          return () => modelClickHandlers.delete(handler);
        },

        onUserInteraction(handler: () => void): Unsubscribe {
          userInteractionHandlers.add(handler);
          return () => userInteractionHandlers.delete(handler);
        },

        addRouteLine(line: RouteLineData): void {
          assertAlive();
          if (!isValidRouteLine(line)) {
            // Fail-closed (spec §11.2): geçersiz id/nokta → layer/source id
            // üretimine hiç girilmez.
            throw new Error('mapbox: invalid route line');
          }
          // Idempotent: aynı id varsa önce kaldır.
          if (routes.has(line.id)) {
            removeRouteFromMap(line.id);
          }
          applyRouteToMap(line);
          routes.set(line.id, line);
        },

        removeRouteLine(id: string): void {
          assertAlive();
          // Geçersiz pattern'li id addRouteLine'dan asla eklenemez → no-op.
          if (typeof id !== 'string' || !ROUTE_LINE_ID_PATTERN.test(id)) return;
          if (!routes.has(id)) return;
          removeRouteFromMap(id);
        },

        setUserLocation(
          position: LatLng | null,
          options?: {
            readonly accuracyMeters?: number;
            readonly headingDeg?: number;
          },
        ): void {
          assertAlive();
          if (position === null) {
            removeUserLocationMarker();
            return;
          }
          // Fail-closed (spec §11.2): Number.isFinite YETMEZ — WGS84
          // aralık doğrulaması (±90/±180) addRouteLine/isValidRouteLine ile
          // aynı desende zorunludur; aralık dışı koordinat throw eder.
          if (
            !position ||
            typeof position.lat !== 'number' ||
            !Number.isFinite(position.lat) ||
            position.lat < -90 ||
            position.lat > 90 ||
            typeof position.lng !== 'number' ||
            !Number.isFinite(position.lng) ||
            position.lng < -180 ||
            position.lng > 180
          ) {
            throw new Error('mapbox: invalid user location');
          }
          const accuracy =
            typeof options?.accuracyMeters === 'number' &&
            Number.isFinite(options.accuracyMeters) &&
            options.accuracyMeters > 0;
          if (!userLocationMarker || !userLocationElement) {
            // Marker DOM'u mevcut desenle: textContent/attribute — innerHTML YOK.
            const element = document.createElement('div');
            element.className = 'map-user-location';
            element.setAttribute('role', 'status');
            element.setAttribute('aria-label', 'Konumunuz');

            const pulse = document.createElement('div');
            pulse.className = 'map-user-location__pulse';
            pulse.setAttribute('aria-hidden', 'true');
            element.appendChild(pulse);

            const dot = document.createElement('div');
            dot.className = 'map-user-location__dot';
            dot.setAttribute('aria-hidden', 'true');
            element.appendChild(dot);

            userLocationMarker = new mapboxgl.Marker({ element })
              .setLngLat([position.lng, position.lat])
              .addTo(map);
            userLocationElement = element;
          } else {
            // Performans: saniyede ~1 güncelleme — marker yeniden kurulmaz,
            // setLngLat ile taşınır.
            userLocationMarker.setLngLat([position.lng, position.lat]);
          }
          // Doğruluk halkası class ile (inline style YOK — CSP §9.4).
          userLocationElement.classList.toggle(
            'map-user-location--accuracy',
            accuracy,
          );
          // Yön göstergesi: heading 0-360 → 8 yönlü SABİT CSS sınıfı
          // (d0..d7; kuantalanmış rotate — inline style YASAK). Geçersiz/
          // yok değer → ok çocuğu kaldırılır (uydurma veri İLETİLMEZ).
          const headingDeg =
            typeof options?.headingDeg === 'number' &&
            Number.isFinite(options.headingDeg) &&
            options.headingDeg >= 0 &&
            options.headingDeg < 360
              ? options.headingDeg
              : null;
          if (headingDeg === null) {
            if (userLocationHeadingElement) {
              userLocationHeadingElement.remove();
              userLocationHeadingElement = null;
            }
          } else {
            if (!userLocationHeadingElement) {
              const heading = document.createElement('div');
              heading.className = 'map-user-location__heading';
              heading.setAttribute('aria-hidden', 'true');

              const beam = document.createElement('div');
              beam.className = 'map-user-location__beam';
              beam.setAttribute('aria-hidden', 'true');
              heading.appendChild(beam);

              const pointer = document.createElement('div');
              pointer.className = 'map-user-location__pointer';
              pointer.setAttribute('aria-hidden', 'true');
              // Google Maps benzeri yukarı bakan chevron ok (SVG namespace ile — innerHTML YOK)
              // Varsayılan (headingDeg=0=kuzey) ok yukarı bakar; heading container döndükçe
              // ok kullanıcının baktığı yönü gösterir.
              const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
              svg.setAttribute('viewBox', '0 0 22 26');
              svg.setAttribute('aria-hidden', 'true');
              const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
              path.setAttribute('d', 'M11 2 L1 16 L7 16 L7 26 L15 26 L15 16 L21 16 Z');
              path.setAttribute('fill', '#1a73e8');
              path.setAttribute('stroke', '#fff');
              path.setAttribute('stroke-width', '1.5');
              svg.appendChild(path);
              pointer.appendChild(svg);
              heading.appendChild(pointer);

              userLocationElement.appendChild(heading);
              userLocationHeadingElement = heading;
            }
            const dirIndex = Math.round(headingDeg / 45) % 8;
            userLocationHeadingElement.className = `map-user-location__heading map-user-location__heading--d${dirIndex}`;
          }
        },

        setStyle(styleId: MapStyleId): void {
          assertAlive();
          const url = STYLE_URLS[styleId];
          // Bilinmeyen stil → no-op (fail-safe; exception atmaz, sessiz kalır).
          if (!url) return;
          // Mevcut stille aynıysa atla (gereksiz re-render yok).
          // `map.getStyle()?.name` KULLANILMAZ — dönen string "Mapbox Standard"
          // gibi insan-okunur isimdir, styleId ile eşleşmez.
          if (lastStyleId === styleId) return;
          map.setStyle(url);
          lastStyleId = styleId;
        },

        destroy(): void {
          if (destroyed) return;
          destroyed = true;
          markers.clear();
          for (const entry of models.values()) {
            entry.marker.remove();
          }
          models.clear();
          for (const id of [...routes.keys()]) {
            removeRouteFromMap(id);
          }
          removeUserLocationMarker();
          mapClickHandlers.clear();
          markerClickHandlers.clear();
          modelClickHandlers.clear();
          userInteractionHandlers.clear();
          compassBtn.remove();
          map.remove();
        },
      };
    },
  };
}

function toLngLatBounds(bbox: BBox): mapboxgl.LngLatBounds {
  return new mapboxgl.LngLatBounds(
    [bbox.west, bbox.south],
    [bbox.east, bbox.north],
  );
}
