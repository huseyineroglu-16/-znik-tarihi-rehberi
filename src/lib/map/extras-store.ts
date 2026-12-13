/**
 * MapExtrasStore — küçük external store (useSyncExternalStore için)
 * RouteNavigator lift çıktısını RouteBuilderClient'tan CityOverlayHost'a
 * React state'e girmeden doğrudan iletmek için.
 *
 * Pattern: useSyncExternalStore ile abone olunan store'u RouteNavigator
 * render-prop'u içinde günceller; host component setState ihtiyacı olmadan
 * yeni extras değerini alır.
 */
import type { RouteNavigatorMapProps } from '@/components/route-navigator/RouteNavigator';

export type Unsubscribe = () => void;

export type MapExtrasStore = {
  readonly getState: () => RouteNavigatorMapProps;
  readonly setState: (next: RouteNavigatorMapProps) => void;
  readonly subscribe: (listener: () => void) => Unsubscribe;
};

/** EMPTY extras — seçim aşamasında veya oturum yokken host haritasına
 *  şehir markerları dışında hiçbir şey gönderilmez. */
export const EMPTY_EXTRAS: RouteNavigatorMapProps = {
  markers: [],
  routeLines: [],
  userLocation: null,
  focusUserLocation: false,
  fitBounds: null,
};

/**
 * İki RouteNavigatorMapProps değerinin anlamlı alanlarını yüzeysel karşılaştırır.
 */
function shallowMapPropsEqual(
  a: RouteNavigatorMapProps,
  b: RouteNavigatorMapProps,
): boolean {
  if (a === b) return true;

  if (a.markers.length !== b.markers.length) return false;
  for (let i = 0; i < a.markers.length; i++) {
    if (a.markers[i]!.id !== b.markers[i]!.id) return false;
  }

  if (a.routeLines.length !== b.routeLines.length) return false;
  for (let i = 0; i < a.routeLines.length; i++) {
    const la = a.routeLines[i]!;
    const lb = b.routeLines[i]!;
    if (la.id !== lb.id || la.role !== lb.role) return false;
    if (la.points !== lb.points) {
      if (la.points.length !== lb.points.length) return false;
      for (let j = 0; j < la.points.length; j++) {
        if (
          la.points[j]!.lat !== lb.points[j]!.lat ||
          la.points[j]!.lng !== lb.points[j]!.lng
        ) {
          return false;
        }
      }
    }
  }

  const ulA = a.userLocation;
  const ulB = b.userLocation;
  if (ulA === null && ulB !== null) return false;
  if (ulA !== null && ulB === null) return false;
  if (ulA !== null && ulB !== null) {
    if (ulA.position.lat !== ulB.position.lat) return false;
    if (ulA.position.lng !== ulB.position.lng) return false;
    if (ulA.accuracyMeters !== ulB.accuracyMeters) return false;
    if (ulA.headingDeg !== ulB.headingDeg) return false;
  }

  if (a.focusUserLocation !== b.focusUserLocation) return false;

  const fbA = a.fitBounds;
  const fbB = b.fitBounds;
  if (fbA === null && fbB !== null) return false;
  if (fbA !== null && fbB === null) return false;
  if (fbA !== null && fbB !== null) {
    if (fbA.west !== fbB.west) return false;
    if (fbA.south !== fbB.south) return false;
    if (fbA.east !== fbB.east) return false;
    if (fbA.north !== fbB.north) return false;
  }

  return true;
}

/** Yeni bir MapExtrasStore örneği oluşturur. Host başına BİR tane. */
export function createMapExtrasStore(): MapExtrasStore {
  let state: RouteNavigatorMapProps = EMPTY_EXTRAS;
  const listeners = new Set<() => void>();

  return {
    getState(): RouteNavigatorMapProps {
      return state;
    },
    setState(next: RouteNavigatorMapProps): void {
      if (shallowMapPropsEqual(state, next)) return;
      state = next;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe(listener: () => void): Unsubscribe {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}