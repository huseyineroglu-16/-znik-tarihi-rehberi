import type { LanguageCode } from '@/lib/providers/types';
import type {
  MapMarkerData,
  MapModelPlacement,
} from '@/lib/providers/types';
import { MapView } from '@/components/map/MapView';

/**
 * Harita yuvası — BOUNDARY (spec §15.2, AGENTS.md sahiplik sınırları).
 *
 * Faz 6: yuva, map-3d-pwa'nın MapView'ini (MapProvider arkasında) gösterir.
 * public-web sayfa kabuğu veriyi (getCityMapData — published-only) await
 * eder ve bu yuvaya prop olarak geçirir; provider'a özgü (mapbox-gl vb.)
 * kod burada YER ALMAZ.
 *
 * Güvenlik (spec §11.2): marker/model verisi YALNIZ published DB
 * sorgularından gelir; marker metadata'sı yalnız primitif değerlerdir.
 */
export function MapSlot({
  citySlug,
  centerLat,
  centerLng,
  defaultZoom,
  label,
  lang = 'tr',
  markers,
  models = [],
}: {
  citySlug: string;
  centerLat: number;
  centerLng: number;
  defaultZoom: number;
  label?: string;
  lang?: LanguageCode;
  markers: readonly MapMarkerData[];
  models?: readonly MapModelPlacement[];
}) {
  return (
    <MapView
      citySlug={citySlug}
      center={{ lat: centerLat, lng: centerLng }}
      zoom={defaultZoom}
      lang={lang}
      markers={markers}
      models={models}
      label={label}
    />
  );
}
