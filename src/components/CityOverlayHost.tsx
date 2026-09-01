'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type {
  LanguageCode,
  LatLng,
  MapMarkerData,
  MapModelPlacement,
} from '@/lib/providers/types';
import {
  type RouteBuilderSite,
  mergeRouteMarkers,
} from '@/components/route-builder/RouteBuilderClient';
import { RouteBuilderClient } from '@/components/route-builder/RouteBuilderClient';
import { MapView } from '@/components/map/MapView';
import { RoutesOverlaySection } from '@/components/routes/RoutesOverlaySection';
import { createMapExtrasStore } from '@/lib/map/extras-store';
import type { MapExtrasStore } from '@/lib/map/extras-store';

export interface CityOverlayHostProps {
  readonly citySlug: string;
  readonly lang: LanguageCode;
  readonly defaultLang: LanguageCode;
  readonly center: LatLng;
  readonly zoom: number;
  readonly approximate: boolean;
  readonly builderSites: readonly RouteBuilderSite[];
  readonly cityMarkers: readonly MapMarkerData[];
  readonly cityModels: readonly MapModelPlacement[];
  readonly routeTitle: string;
  readonly routeCloseLabel: string;
  readonly routeCreateLabel: string;
  readonly children: ReactNode;
}

export function CityOverlayHost({
  citySlug,
  lang,
  defaultLang,
  center,
  zoom,
  approximate,
  builderSites,
  cityMarkers,
  cityModels,
  routeTitle,
  routeCloseLabel,
  routeCreateLabel,
  children,
}: CityOverlayHostProps) {
  const [routesOpen, setRoutesOpen] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);

  const storeRef = useRef<MapExtrasStore | null>(null);
  if (storeRef.current === null) {
    storeRef.current = createMapExtrasStore();
  }
  const store = storeRef.current;

  const extras = useSyncExternalStore(
    store.subscribe,
    store.getState,
    store.getState,
  );

  const handleToggleRoutes = useCallback(() => {
    setBuilderOpen(false);
    setRoutesOpen((prev) => !prev);
  }, []);

  const handleCloseRoutes = useCallback(() => {
    setRoutesOpen(false);
  }, []);

  const handleCreateRoute = useCallback(() => {
    setRoutesOpen(false);
    setBuilderOpen(true);
  }, []);

  const handleCloseBuilder = useCallback(() => {
    setBuilderOpen(false);
  }, []);

  useEffect(() => {
    if (!routesOpen && !builderOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (builderOpen) {
        handleCloseBuilder();
      } else if (routesOpen) {
        handleCloseRoutes();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [routesOpen, builderOpen, handleCloseRoutes, handleCloseBuilder]);

  return (
    <>
      <div className="city-home__map">
        <MapView
          citySlug={citySlug}
          center={center}
          zoom={zoom}
          lang={lang}
          markers={mergeRouteMarkers(cityMarkers, extras.markers)}
          models={cityModels}
          routeLines={extras.routeLines}
          userLocation={extras.userLocation}
          focusUserLocation={extras.focusUserLocation}
          fitBounds={extras.fitBounds}
        />
      </div>

      <RoutesOverlaySection
        routeTitle={routeTitle}
        routeCloseLabel={routeCloseLabel}
        routeCreateLabel={routeCreateLabel}
        onCreateRoute={handleCreateRoute}
        citySlug={citySlug}
        lang={lang}
        defaultLang={defaultLang}
        open={routesOpen}
        onToggle={handleToggleRoutes}
        onClose={handleCloseRoutes}
      >
        {children}
      </RoutesOverlaySection>

      {builderOpen ? (
        <RouteBuilderClient
          sites={builderSites}
          lang={lang}
          citySlug={citySlug}
          center={center}
          zoom={zoom}
          approximate={approximate}
          cityMarkers={cityMarkers}
          cityModels={cityModels}
          embedded={{
            store,
            onClose: handleCloseBuilder,
          }}
        />
      ) : null}
    </>
  );
}