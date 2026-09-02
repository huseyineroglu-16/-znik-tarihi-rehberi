'use client';

import type { LanguageCode, LatLng, TransportMode } from '@/lib/providers/types';
import type { NavigatorStop } from '@/components/route-navigator/navigator-core';

/**
 * UserRouteList — "Kullanıcı Rotaları" (geçici kullanıcı rotaları) bölümü
 * (spec §9.2 rota overlay kartı; §16.2 gizlilik).
 *
 * - Veri kaynağı: CityOverlayHost'un BELLEK-İÇİ React state'i (builder'dan
 *   "Rotayı Kaydet" ile iletilen seçimler). localStorage/sessionStorage/
 *   URL/DB/analytics/log YASAK (§16.2) — sayfa yenilendiğinde liste otomatik
 *   boşalır; SW cache'e DEĞER girmez (yalnız interaktif state).
 * - "Başlat": onStartRoute callback'ini tetikler — CityOverlayHost
 *   RouteNavigator mount eder (kendi rotanı oluştur / ön tanımlı rota ile
 *   AYNI desen).
 * - "Sil": yalnız host bellek-içi state'inden kaldırır (onRemove(id)).
 * - Rota adı YALNIZ metin olarak render edilir (React escape; ad
 *   normalizeUserRouteName ile trim + ≤60 karakter doğrulanmıştır).
 */

/** Bellek-içi kayıtlı geçici kullanıcı rotası (host state'inde yaşar). */
export interface SavedUserRoute {
  readonly id: string;
  readonly name: string;
  readonly stops: readonly NavigatorStop[];
  readonly transportMode: TransportMode;
}

export type StartResolution =
  | { readonly kind: 'located'; readonly start: LatLng }
  | { readonly kind: 'fallback' };

/**
 * Kayıtlı rotadan NavigatorSession üretir (saf yardımcı — test edilebilir).
 */
export function buildUserRouteSession(
  route: SavedUserRoute,
  resolution: StartResolution,
): { stops: readonly NavigatorStop[]; transportMode: TransportMode; start?: LatLng; locationFallback: boolean } {
  return {
    stops: route.stops,
    transportMode: route.transportMode,
    ...(resolution.kind === 'located' ? { start: resolution.start } : {}),
    locationFallback: resolution.kind === 'fallback',
  };
}

function transportLabel(mode: TransportMode, lang: LanguageCode): string {
  switch (mode) {
    case 'car':
      return lang === 'en' ? 'Car' : 'Araç';
    case 'bike':
      return lang === 'en' ? 'Bike' : 'Bisiklet';
    default:
      return lang === 'en' ? 'Walking' : 'Yürüyüş';
  }
}

export function UserRouteList({
  routes,
  lang,
  onStartRoute,
  onRemove,
}: {
  readonly routes: readonly SavedUserRoute[];
  readonly lang: LanguageCode;
  readonly onStartRoute: (route: SavedUserRoute) => void;
  readonly onRemove: (id: string) => void;
}) {
  // Bellek-içi liste boşsa bölüm render EDİLMEZ (panel sade kalır; kayıtlı
  // rota yokken gizlilik gereği hiçbir yüzeyde kullanıcı rotası görünmez).
  if (routes.length === 0) return null;

  const title = lang === 'en' ? 'Your Routes' : 'Kullanıcı Rotaları';
  const startLabel = lang === 'en' ? 'Start' : 'Başlat';
  const removeLabel = lang === 'en' ? 'Delete' : 'Sil';
  const stopsLabel = lang === 'en' ? 'stops' : 'durak';
  const hint =
    lang === 'en'
      ? 'My routes are kept only for this page session and cleared on refresh.'
      : 'Kullanıcı rotaları yalnız bu sayfa oturumunda saklanır; yenilemede silinir.';

  return (
    <section className="user-route-list" aria-label={title}>
      <h3 className="user-route-list__title">{title}</h3>
      <ul className="card-list user-route-list__items">
        {routes.map((route) => (
          <li key={route.id} className="user-route-item">
            <article className="card user-route-card">
              <div className="card__body">
                <h4 className="card__title">{route.name}</h4>
                <p className="card__meta">
                  <span className="badge">
                    {route.stops.length} {stopsLabel}
                  </span>
                  <span className="badge">
                    {transportLabel(route.transportMode, lang)}
                  </span>
                </p>
              </div>
            </article>
            <div className="user-route-item__actions">
              <button
                type="button"
                className="cta cta--small"
                onClick={() => onStartRoute(route)}
              >
                {startLabel}
              </button>
              <button
                type="button"
                className="cta cta--small cta--ghost"
                onClick={() => onRemove(route.id)}
              >
                {removeLabel}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p className="user-route-list__hint">{hint}</p>
    </section>
  );
}