'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type {
  BBox,
  LanguageCode,
  MapHandle,
  MapMarkerData,
  MapModelPlacement,
  MapStyleId,
  RouteLineData,
} from '@/lib/providers/types';
import { Model3DViewer } from '@/components/model3d/Model3DViewer';
import { createUserLocationFocus } from '@/components/map/user-location-focus';
import { createFitBoundsOnce } from '@/components/map/fit-bounds-once';

/**
 * MapView — MapProvider soyutlaması arkasında etkileşimli harita (spec §11,
 * §15.2). public-web sayfa kabuğuna GÖMÜLÜR; sayfa sahipliği public-web'de
 * kalır, harita DAVRANIŞI map-3d-pwa'dır.
 *
 * Güvenlik:
 *  - Marker verisi YALNIZ published server verisinden (props); marker
 *    metadata'sı primitiflerden oluşur (§11.2 — script injection imkânsız).
 *  - Marker tıklama → YALNIZ internal navigasyon: hedef path `/{citySlug}/`
 *    prefix'i + slug biçimiyle doğrulanır; dış URL/javascript: YOK.
 *  - mapbox-gl bundle'dan İZOLE: provider registry dinamik import edilir
 *    (chunk'lar yalnız harita gösterilirken yüklenir).
 *  - Provider hatası/token yokluğu → güvenli statik fallback (fail-safe).
 *
 * SSR: etkileşimli kısım yalnızca hydration SONRASI monte edilir (MapCanvas);
 * sunucu her zaman erişilebilir placeholder + data-map-slot üretir.
 */

/**
 * Canlı kullanıcı konumu görünümü (opsiyonel MapView extension — canlı
 * navigasyon). Yalnızca görsel veri taşır; adapter sabit CSS sınıflarıyla
 * render eder (inline style YASAK).
 */
export interface MapUserLocationView {
  readonly position: { lat: number; lng: number };
  readonly accuracyMeters?: number;
  readonly headingDeg?: number;
}

interface MapViewProps {
  readonly citySlug: string;
  readonly center: { lat: number; lng: number };
  readonly zoom: number;
  readonly minZoom?: number;
  readonly maxZoom?: number;
  /** Başlangıç eğim açısı (0–85°); varsayılan DEFAULT_MAP_PITCH (3D görünüm). */
  readonly pitch?: number;
  readonly styleId?: MapStyleId;
  readonly lang: LanguageCode;
  readonly markers: readonly MapMarkerData[];
  readonly models?: readonly MapModelPlacement[];
  /**
   * OPSİYONEL (canlı navigasyon; map-3d-pwa): rota çizgileri. Adapter
   * addRouteLine ile idempotent ekler; MapHandle dışarıya SIZMAZ. Veril-
   * mediğinde mevcut kullanımlar ETKİLENMEZ.
   */
  readonly routeLines?: readonly RouteLineData[];
  /** OPSİYONEL (canlı navigasyon): tekil kullanıcı konumu; null → temizle. */
  readonly userLocation?: MapUserLocationView | null;
  /**
   * OPSİYONEL (canlı navigasyon; map-3d-pwa): true iken kullanıcı konumunun
   * İLK düzeltmesinde harita konuma flyTo ile yaklaşır (Google Maps tarzı;
   * odak oturumu başına BİR kez — her ~1Hz güncellemede değil). Odak
   * kapatılıp yeniden açılırsa tekrar odaklanır. Verilmediğinde mevcut
   * kullanımlar ETKİLENMEZ.
   */
  readonly focusUserLocation?: boolean;
  /**
   * OPSİYONEL (rota önizleme; map-3d-pwa): rota bbox'ı — harita hazır
   * olduğunda fitBounds TEK SEFERLİK uygulanır (fit-bounds-once makinesi;
   * "Durdur"/navigasyon geçişleri yeniden tetiklemez, focusUserLocation
   * ile çelişmez: fitBounds ÖNCE, ilk konum flyTo'su SONRA). null/veril-
   * mediğinde mevcut kullanımlar ETKİLENMEZ.
   */
  readonly fitBounds?: BBox | null;
  readonly label?: string;
}

/** Varsayılan başlangıç eğimi — 3D modellerin algılanabilirliği için 45°. */
const DEFAULT_MAP_PITCH = 45;

/** İlk konum düzeltmesinde kullanıcıya odaklanma zoom'u (canlı navigasyon). */
const FOCUS_USER_LOCATION_ZOOM = 16.5;

/** Önizleme fitBounds dolgusu (px) — panel/sheet kenarları için pay. */
const FIT_BOUNDS_PADDING_PX = 56;

/** Internal hedef path doğrulaması: /{citySlug}/... + slug segmentleri. */
function isInternalCityPath(path: unknown, citySlug: string): path is string {
  if (typeof path !== 'string' || path.length > 200) return false;
  const pattern = new RegExp(`^/${citySlug}(/[a-z0-9-]+){0,3}$`);
  return pattern.test(path);
}

/**
 * Model kategorisi → deterministik renk rozeti class'ı (panel UI).
 * GÜVENLİK: kategori dizesi class'a ASLA doğrudan yazılmaz; yalnızca
 * hash'ten türetilen SABİT palet indeksi kullanılır (CSS injection yüzeyi
 * yok). Inline style YASAK (CSP style-src 'self') — renkler globals.css'te.
 */
function modelCategoryDotClass(category: string | undefined): string {
  if (!category) return 'map-view__model-dot--c0';
  let hash = 0;
  for (let i = 0; i < category.length; i++) {
    hash = (hash * 31 + category.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % 6;
  return `map-view__model-dot--c${index}`;
}

export function MapView(props: MapViewProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const ariaLabel =
    props.label ??
    (props.lang === 'en'
      ? `${props.citySlug} interactive map`
      : `${props.citySlug} etkileşimli harita`);

  if (!mounted) {
    // SSR / hydration öncesi: erişilebilir statik yuva
    return (
      <section
        aria-label={ariaLabel}
        data-map-slot={props.citySlug}
        data-map-view={props.citySlug}
        className="map-view"
      >
        <div className="map-view__fallback" role="status">
          <p>
            {props.lang === 'en' ? 'Loading map…' : 'Harita yükleniyor…'}
          </p>
        </div>
      </section>
    );
  }
  return <MapCanvas {...props} label={ariaLabel} />;
}

type LoadState = 'loading' | 'ready' | 'fallback';

function MapCanvas({
  citySlug,
  center,
  zoom,
  minZoom,
  maxZoom,
  pitch = DEFAULT_MAP_PITCH,
  styleId = 'standard',
  lang,
  markers,
  models = [],
  routeLines,
  userLocation,
  focusUserLocation,
  fitBounds,
  label,
}: MapViewProps & { label: string }) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [selectedModel, setSelectedModel] = useState<MapModelPlacement | null>(null);
  const [modelsPanelOpen, setModelsPanelOpen] = useState(false);
  const [needsRecenter, setNeedsRecenter] = useState(false);
  // Harita handle'ı efektlere ref üzerinden ulaşılır — handle DDIŞARI SIZMAZ
  // (kontrat: MapView kullanıcısı yalnızca declarative props görür).
  const handleRef = useRef<MapHandle | null>(null);
  const userLocationRef = useRef<MapUserLocationView | null | undefined>(userLocation);
  userLocationRef.current = userLocation;
  const appliedRouteIdsRef = useRef<Set<string>>(new Set());
  const appliedMarkerIdsRef = useRef<Set<string>>(new Set());
  // İlk konum düzeltmesinde tek seferlik flyTo kararı (saf makine; testli).
  const userLocationFocusRef = useRef(createUserLocationFocus());
  // Önizlemede tek seferlik fitBounds kararı (saf makine; testli).
  const fitBoundsOnceRef = useRef(createFitBoundsOnce());
  // Handle her kurulduğunda senkron efektleri yeniden çalıştır (citySlug
  // değişiminde state zaten 'ready' olabilir → epoch garantisi).
  const [mapEpoch, setMapEpoch] = useState(0);

  // Marker tıklama → internal navigation (dış URL yok).
  const onMarkerClick = useCallback(
    (marker: MapMarkerData) => {
      const target = marker.metadata.targetPath;
      if (isInternalCityPath(target, citySlug)) {
        router.push(target);
      }
    },
    [citySlug, router],
  );

  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | undefined;

    void (async () => {
      try {
        // Dinamik import: mapbox-gl yalnız bu sayfa için yüklenen chunk'ta.
        const { getProviderRegistry } = await import('@/lib/providers/registry');
        if (disposed || !containerRef.current) return;
        const mapProvider = getProviderRegistry().map;
        const handle = await mapProvider.createMap(containerRef.current, {
          center,
          zoom,
          pitch,
          ...(minZoom !== undefined ? { minZoom } : {}),
          ...(maxZoom !== undefined ? { maxZoom } : {}),
          styleId,
          lang,
        });
        if (disposed) {
          handle.destroy();
          return;
        }

        const unsubscribeMarkerClick = handle.onMarkerClick(onMarkerClick);
        // Haritadaki 3D rozet tıklaması da viewer'ı açar (panel ile aynı akış).
        const unsubscribeModelClick = handle.onModelClick((model) => {
          setSelectedModel(model);
          setModelsPanelOpen(false);
        });
        // Kullanıcı haritayı elle kaydırdığında/döndürdüğünde konum varsa "Ortala" butonunu göster
        const unsubscribeUserInteraction = handle.onUserInteraction?.(() => {
          if (userLocationRef.current) {
            setNeedsRecenter(true);
          }
        });
        // Marker'lar kurulumda DEĞİL senkron efektiyle uygulanır (tek
        // haritalı akış: seçim → rota önizleme → navigasyon arasında
        // markers prop'u değişebilir; handle dışarıya sızmaz).
        for (const model of models) {
          // CDN allowlist dışı model URL'leri adapter'da reddedilir; harita
          // tek bozuk modelle çökmez (fail-safe).
          await handle.addModel(model).catch(() => undefined);
        }

        handleRef.current = handle;
        appliedRouteIdsRef.current = new Set();
        appliedMarkerIdsRef.current = new Set();
        setState('ready');
        setMapEpoch((epoch) => epoch + 1);
        cleanup = () => {
          unsubscribeMarkerClick();
          unsubscribeModelClick();
          unsubscribeUserInteraction?.();
          handleRef.current = null;
          handle.destroy();
        };
      } catch {
        // Token yok / provider hatası / ağ → statik fallback (fail-safe).
        if (!disposed) setState('fallback');
      }
    })();

    return () => {
      disposed = true;
      cleanup?.();
    };
    // Marker'lar senkron efektiyle, modeller kurulumda uygulanır (server'dan
    // gelen listeler); harita kurulumu yalnızca citySlug değişiminde yeniden
    // yapılır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [citySlug, onMarkerClick]);

  // ─── Marker senkronizasyonu (declarative; tek haritalı akış) ───
  // Seçim aşaması şehir markerları → rota önizlemesinde +durak markerları:
  // markers prop'u değiştikçe delta uygulanır (ekle/çıkar). Kurulumdan
  // sonra prop'u hiç değiştirmeyen mevcut kullanımlar ETKİLENMEZ.
  useEffect(() => {
    const handle = handleRef.current;
    if (!handle || state !== 'ready') return;
    const wanted = new Set(markers.map((marker) => marker.id));
    for (const id of appliedMarkerIdsRef.current) {
      if (!wanted.has(id)) {
        handle.removeMarker(id);
        appliedMarkerIdsRef.current.delete(id);
      }
    }
    for (const marker of markers) {
      if (appliedMarkerIdsRef.current.has(marker.id)) continue;
      try {
        // Adapter id/koordinat/metadata doğrulaması yapar (fail-closed);
        // geçersiz marker haritayı BOZMAZ — atlanır.
        handle.addMarker(marker);
        appliedMarkerIdsRef.current.add(marker.id);
      } catch {
        // Fail-safe: bozuk tek marker tüm haritayı düşürmez.
      }
    }
  }, [markers, state, mapEpoch]);

  // ─── Rota çizgisi senkronizasyonu (opsiyonel props; declarative) ───
  useEffect(() => {
    const handle = handleRef.current;
    if (!handle || state !== 'ready') return;
    const lines = routeLines ?? [];
    const wanted = new Set(lines.map((line) => line.id));
    for (const id of appliedRouteIdsRef.current) {
      if (!wanted.has(id)) {
        handle.removeRouteLine(id);
        appliedRouteIdsRef.current.delete(id);
      }
    }
    for (const line of lines) {
      try {
        // Adapter id pattern + koordinat doğrulaması yapar (fail-closed);
        // geçersiz çizgi haritayı BOZMAZ — atlanır.
        handle.addRouteLine(line);
        appliedRouteIdsRef.current.add(line.id);
      } catch {
        // Fail-safe: bozuk tek çizgi tüm haritayı düşürmez.
      }
    }
  }, [routeLines, state, mapEpoch]);

  // ─── Kullanıcı konumu senkronizasyonu (opsiyonel props; ~1Hz) ───
  useEffect(() => {
    const handle = handleRef.current;
    if (!handle || state !== 'ready') return;
    try {
      if (userLocation) {
        handle.setUserLocation(
          userLocation.position,
          {
            ...(userLocation.accuracyMeters !== undefined
              ? { accuracyMeters: userLocation.accuracyMeters }
              : {}),
            ...(userLocation.headingDeg !== undefined
              ? { headingDeg: userLocation.headingDeg }
              : {}),
          },
        );
      } else {
        handle.setUserLocation(null);
      }
    } catch {
      // Geçersiz konum adapter'da reddedilir; harita düşmez (fail-safe).
    }
  }, [userLocation, state, mapEpoch]);

  // ─── Önizleme fitBounds (opsiyonel; TEK SEFER — saf makine) ───
  // Rota önizlemesi hazır olduğunda harita rota bbox'ını bir kez gösterir
  // (fit-bounds-once): "Durdur"/navigasyon geçişleri yeniden tetiklemez,
  // focusUserLocation ilk konum flyTo'suyla çelişmez (fitBounds önce).
  useEffect(() => {
    const machine = fitBoundsOnceRef.current;
    // Harita örneği yeniden kurulduysa (epoch değişimi) yeniden silahlan.
    machine.onMapInstanceChange(mapEpoch);
    const handle = handleRef.current;
    if (!fitBounds || state !== 'ready') return;
    if (!machine.consume(fitBounds, true)) return;
    try {
      handle?.fitBounds(fitBounds, FIT_BOUNDS_PADDING_PX);
    } catch {
      // Adapter bbox'ı reddederse harita düşmez (fail-safe).
    }
  }, [fitBounds, state, mapEpoch]);

  // ─── İlk konum düzeltmesinde kullanıcıya flyTo (opsiyonel; tek sefer) ───
  useEffect(() => {
    const focus = userLocationFocusRef.current;
    if (!focusUserLocation) {
      // Odak kapandı (durduruldu/GPS reddi) → yeniden silahlan: bir sonraki
      // etkinleşmede ("Devam et") ilk düzeltmede tekrar odaklanılır.
      focus.onFocusEnabledChange(false);
      return;
    }
    const handle = handleRef.current;
    if (!handle || state !== 'ready' || !userLocation) return;
    if (!focus.consume(true, true)) return;
    try {
      // Google Maps tarzı: kullanıcı konumuna yaklaş (rota zaten çizili).
      handle.flyTo(userLocation.position, FOCUS_USER_LOCATION_ZOOM);
      setNeedsRecenter(false);
    } catch {
      // Adapter koordinatı reddederse harita düşmez (fail-safe).
    }
  }, [focusUserLocation, userLocation, state, mapEpoch]);

  // Kullanıcı konumu kaybolursa ortalama butonunu kapat
  useEffect(() => {
    if (!userLocation) {
      setNeedsRecenter(false);
    }
  }, [userLocation]);

  const handleRecenter = useCallback(() => {
    const handle = handleRef.current;
    const loc = userLocationRef.current;
    if (!handle || !loc) return;
    try {
      handle.flyTo(loc.position, FOCUS_USER_LOCATION_ZOOM);
    } catch {
      // Adapter koordinatı reddederse harita düşmez (fail-safe).
    }
    setNeedsRecenter(false);
  }, []);

  return (
    <section
      aria-label={label}
      data-map-slot={citySlug}
      data-map-view={citySlug}
      className="map-view"
    >
      <div
        ref={containerRef}
        className="map-view__canvas"
        data-map-state={state}
      />
      {state !== 'ready' ? (
        <div className="map-view__fallback" role="status">
          <p>
            {state === 'loading'
              ? lang === 'en'
                ? 'Loading map…'
                : 'Harita yükleniyor…'
              : lang === 'en'
                ? 'Interactive map is unavailable right now. Site list below remains fully accessible.'
                : 'Etkileşimli harita şu anda kullanılamıyor. Aşağıdaki eser listesi tamamen erişilebilir durumda.'}
          </p>
        </div>
      ) : null}

      {needsRecenter && userLocation ? (
        <button
          type="button"
          className="map-recenter-btn route-navigator__recenter map-view__recenter-btn"
          onClick={handleRecenter}
          aria-label={
            lang === 'en'
              ? 'Re-center map on your location'
              : 'Haritayı konumunuza ortalayın'
          }
        >
          {lang === 'en' ? '🎯 Re-center' : '🎯 Ortala'}
        </button>
      ) : null}

      {models.length > 0 ? (
        <div className="map-view__models">
          <button
            type="button"
            className="map-view__models-toggle"
            aria-expanded={modelsPanelOpen}
            onClick={() => setModelsPanelOpen((open) => !open)}
          >
            {lang === 'en' ? '3D models' : '3D modeller'} ({models.length})
          </button>
          {modelsPanelOpen ? (
            <ul className="map-view__models-list">
              {models.map((model) => (
                <li key={model.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedModel(model);
                      setModelsPanelOpen(false);
                    }}
                  >
                    <span
                      className={`map-view__model-dot ${modelCategoryDotClass(model.category)}`}
                      aria-hidden="true"
                    />
                    <span>{model.title ?? '3D'}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {selectedModel ? (
        <div className="map-view__model-overlay">
          <Model3DViewer
            glbUrl={selectedModel.glbUrl}
            fileChecksum={selectedModel.fileChecksum}
            posterUrl={selectedModel.posterUrl}
            posterChecksum={selectedModel.posterFileChecksum}
            lang={lang}
            onClose={() => setSelectedModel(null)}
          />
        </div>
      ) : null}
    </section>
  );
}
