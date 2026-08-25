'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type {
  LanguageCode,
  MapMarkerData,
  MapModelPlacement,
  MapStyleId,
} from '@/lib/providers/types';
import { Model3DViewer } from '@/components/model3d/Model3DViewer';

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
  readonly label?: string;
}

/** Varsayılan başlangıç eğimi — 3D modellerin algılanabilirliği için 45°. */
const DEFAULT_MAP_PITCH = 45;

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
  label,
}: MapViewProps & { label: string }) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [selectedModel, setSelectedModel] = useState<MapModelPlacement | null>(null);
  const [modelsPanelOpen, setModelsPanelOpen] = useState(false);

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
        for (const marker of markers) handle.addMarker(marker);
        for (const model of models) {
          // CDN allowlist dışı model URL'leri adapter'da reddedilir; harita
          // tek bozuk modelle çökmez (fail-safe).
          await handle.addModel(model).catch(() => undefined);
        }

        setState('ready');
        cleanup = () => {
          unsubscribeMarkerClick();
          unsubscribeModelClick();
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
    // Marker/model listeleri server'dan gelir; kimlik bazlı yeniden kurulum
    // yalnızca içerik değişiminde olur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [citySlug, onMarkerClick]);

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
