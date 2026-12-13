'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type {
  LanguageCode,
  LatLng,
  MapMarkerData,
  MapModelPlacement,
} from '@/lib/providers/types';
import {
  type RouteBuilderSite,
  type UserRouteDraft,
  type NavigatorSession,
  mergeRouteMarkers,
  resolveStart,
} from '@/components/route-builder/RouteBuilderClient';
import type { NavigatorStop } from '@/components/route-navigator/navigator-core';
import { RouteBuilderClient } from '@/components/route-builder/RouteBuilderClient';
import {
  RouteNavigator,
  type RouteNavigatorMapProps,
} from '@/components/route-navigator/RouteNavigator';
import { MapView } from '@/components/map/MapView';
import { RoutesOverlaySection } from '@/components/routes/RoutesOverlaySection';
import {
  PredefinedRouteList,
  fetchRouteDetail,
  stopsToNavigatorStops,
} from '@/components/routes/PredefinedRouteList';
import { UserRouteList, type SavedUserRoute } from '@/components/routes/UserRouteList';
import type { PublicRouteListItem } from '@/lib/api/public-queries';
import { createMapExtrasStore, EMPTY_EXTRAS } from '@/lib/map/extras-store';
import type { MapExtrasStore } from '@/lib/map/extras-store';

/** Render sırasında senkron external store güncellemesini önlemek için effect köprüsü. */
function SyncMapExtras({
  store,
  mapProps,
}: {
  store: MapExtrasStore;
  mapProps: RouteNavigatorMapProps;
}) {
  useEffect(() => {
    store.setState(mapProps);
  }, [store, mapProps]);
  return null;
}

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
  readonly publishedRoutes: readonly PublicRouteListItem[];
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
  publishedRoutes,
}: CityOverlayHostProps) {
  const [routesOpen, setRoutesOpen] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);

  /**
   * Geçici kullanıcı rotaları ("Rotalarım") — YALNIZCA bellek-içi React
   * state (spec §16.2): rota seçimi/koordinatları localStorage/
   * sessionStorage/URL/DB/analytics/log'a ASLA yazılmaz; sayfa yenilendiğinde
   * liste otomatik boşalır (ürün + gizlilik gereği). SW cache'e girmez.
   */
  const [userRoutes, setUserRoutes] = useState<SavedUserRoute[]>([]);
  const userRouteSeqRef = useRef(0);

  // Ön tanımlı rota navigasyon oturumu (tek state — preview yok, direkt RouteNavigator)
  const [navSession, setNavSession] = useState<NavigatorSession | null>(null);
  const [navLoading, setNavLoading] = useState(false);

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
    setNavSession(null);
    store.setState(EMPTY_EXTRAS);
    setRoutesOpen((prev) => !prev);
  }, [store]);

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

  /** Builder'dan geçici rota kaydı — bellek-içi listeye ekler (GPS yok). */
  const handleSaveUserRoute = useCallback((draft: UserRouteDraft) => {
    userRouteSeqRef.current += 1;
    const saved: SavedUserRoute = {
      id: `user-route-${userRouteSeqRef.current}`,
      name: draft.name,
      stops: draft.stops,
      transportMode: draft.transportMode,
    };
    setUserRoutes((prev) => [...prev, saved]);
  }, []);

  /** "Sil": kaydı yalnız bellek-içi state'ten kaldırır. */
  const handleRemoveUserRoute = useCallback((id: string) => {
    setUserRoutes((prev) => prev.filter((route) => route.id !== id));
  }, []);

  // ─── Ön tanımlı rota: direkt RouteNavigator mount ───

  /** "Bu rotayı başlat" → rota detayını yükle, GPS al, RouteNavigator mount (kendi akışını yönetir). */
  const handleStartPredefinedRoute = useCallback(async (routeSlug: string) => {
    setRoutesOpen(false);
    setNavLoading(true);

    const detail = await fetchRouteDetail(citySlug, routeSlug, lang);
    if (!detail || detail.stops.length < 2) {
      setNavLoading(false);
      return;
    }

    const resolution = await resolveStart();
    setNavSession({
      stops: stopsToNavigatorStops(detail.stops),
      transportMode: detail.transport.toLowerCase() as 'walking' | 'car' | 'bike',
      ...(resolution.kind === 'located' ? { start: resolution.start } : {}),
      locationFallback: resolution.kind === 'fallback',
    });
    setNavLoading(false);
  }, [citySlug, lang]);

  /** Kullanıcı rotası başlat → GPS al, RouteNavigator mount (tüm rotalar AYNI desen). */
  const handleStartUserRoute = useCallback(async (route: SavedUserRoute) => {
    if (route.stops.length < 2) return;
    setRoutesOpen(false);
    setNavLoading(true);

    const resolution = await resolveStart();
    setNavSession({
      stops: route.stops,
      transportMode: route.transportMode,
      ...(resolution.kind === 'located' ? { start: resolution.start } : {}),
      locationFallback: resolution.kind === 'fallback',
    });
    setNavLoading(false);
  }, []);

  /** Navigasyon çıkış. */
  const handleNavExit = useCallback(() => {
    setNavSession(null);
    store.setState(EMPTY_EXTRAS);
    setRoutesOpen(true);
  }, [store]);

  useEffect(() => {
    if (!routesOpen && !builderOpen && !navSession) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (builderOpen) handleCloseBuilder();
      else if (navSession) handleNavExit();
      else if (routesOpen) handleCloseRoutes();
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [routesOpen, builderOpen, navSession, handleCloseBuilder, handleCloseRoutes, handleNavExit]);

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
        userRoutesSection={
          <UserRouteList
            routes={userRoutes}
            lang={lang}
            onStartRoute={handleStartUserRoute}
            onRemove={handleRemoveUserRoute}
          />
        }
      >
        <PredefinedRouteList
          routes={publishedRoutes}
          citySlug={citySlug}
          lang={lang}
          onPreviewRoute={handleStartPredefinedRoute}
        />
      </RoutesOverlaySection>

      {/* Ön tanımlı rota: yükleme */}
      {navLoading ? (
        <div className="route-builder-overlay">
          <div className="route-builder-backdrop" aria-hidden="true" />
          <div className="route-optimize-loading">
            <p>{lang === 'en' ? 'Loading route…' : 'Rota hazırlanıyor…'}</p>
          </div>
        </div>
      ) : null}

      {/* Navigasyon oturumu — RouteNavigator (kendi overlay + panel + store'a yazar) */}
      {navSession ? (
        <RouteNavigator
          citySlug={citySlug}
          lang={lang}
          stops={navSession.stops}
          {...(navSession.start !== undefined ? { start: navSession.start } : {})}
          transportMode={navSession.transportMode}
          approximate={approximate}
          locationFallback={navSession.locationFallback}
          onExit={handleNavExit}
        >
          {store
            ? (mapProps) => <SyncMapExtras store={store} mapProps={mapProps} />
            : undefined}
        </RouteNavigator>
      ) : null}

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
            onSaveRoute: handleSaveUserRoute,
          }}
        />
      ) : null}
    </>
  );
}