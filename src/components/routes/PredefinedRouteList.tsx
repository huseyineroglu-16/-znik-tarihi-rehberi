'use client';

import { useState } from 'react';
import type { LanguageCode } from '@/lib/providers/types';
import type { NavigatorStop } from '@/components/route-navigator/navigator-core';
import type { PublicRouteListItem } from '@/lib/api/public-queries';

/**
 * Route stop reference from the public API.
 */
export interface RouteStopRef {
  order: number;
  site?: { slug: string; name: string; lat: number; lng: number };
  place?: { slug: string; name: string; lat: number; lng: number };
  photoPoint?: { name: string; lat: number; lng: number };
}

/** Detail data returned by the public routes API. */
export interface RouteDetailData {
  slug: string;
  name: string;
  transport: string;
  stops: RouteStopRef[];
}

/**
 * Fetch route detail from the public API.
 */
export async function fetchRouteDetail(citySlug: string, routeSlug: string, lang: LanguageCode): Promise<RouteDetailData | null> {
  const langParam = lang !== 'tr' ? `?lang=${lang}` : '';
  try {
    const res = await fetch(`/api/cities/${citySlug}/routes/${routeSlug}${langParam}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { route: RouteDetailData };
    return data.route;
  } catch { return null; }
}

/**
 * Convert RouteStopRef[] to NavigatorStop[].
 */
export function stopsToNavigatorStops(stops: RouteStopRef[]): NavigatorStop[] {
  const result: NavigatorStop[] = [];
  for (const stop of stops) {
    const ref = stop.site ?? stop.place ?? stop.photoPoint;
    if (!ref || typeof ref.lat !== 'number' || typeof ref.lng !== 'number') continue;
    const id = 'slug' in ref && typeof ref.slug === 'string' ? ref.slug : ref.name;
    result.push({ id, name: ref.name, lat: ref.lat, lng: ref.lng });
  }
  return result;
}

/**
 * Ön tanımlı rotalar listesi. "Bu rotayı başlat" tıklanınca
 * onPreviewRoute callback'ini tetikler; önizleme + navigasyon
 * CityOverlayHost tarafından yönetilir (burada değil).
 */
export function PredefinedRouteList({
  routes,
  citySlug,
  lang,
  onPreviewRoute,
}: {
  readonly routes: readonly PublicRouteListItem[];
  readonly citySlug: string;
  readonly lang: LanguageCode;
  readonly onPreviewRoute: (routeSlug: string) => void;
}) {
  const [loading, setLoading] = useState<string | null>(null);

  // Rota listesi
  if (routes.length === 0) {
    return <p className="empty-state">{lang === 'en' ? 'No routes yet.' : 'Henüz rota yok.'}</p>;
  }

  return (
    <section className="predefined-route-section">
      <h3 className="predefined-route-section__title">
        {lang === 'en' ? 'Route Suggestions' : 'Rota Tavsiyeleri'}
      </h3>
      <ul className="card-list predefined-route-list">
      {routes.map((route) => {
        const name = typeof route.name === 'object' && route.name !== null
          ? String((route.name as Record<string, string>)[lang] ?? (route.name as Record<string, string>).tr ?? route.slug)
          : route.slug;
        const description = typeof route.description === 'object' && route.description !== null
          ? String((route.description as Record<string, string>)[lang] ?? (route.description as Record<string, string>).tr ?? '')
          : '';
        return (
          <li key={route.slug} className="predefined-route-item">
            <article className="card route-card">
              <div className="card__body">
                <h3 className="card__title">
                  <a href={`/${citySlug}/rota/${route.slug}`}>{name}</a>
                </h3>
                {description ? <p className="card__text">{description}</p> : null}
                <p className="card__meta">
                  <span className="badge">
                    {route.transport === 'WALKING' ? (lang === 'en' ? 'Walking' : 'Yürüyüş')
                      : route.transport === 'CAR' ? (lang === 'en' ? 'Car' : 'Araç')
                      : route.transport === 'BIKE' ? (lang === 'en' ? 'Bike' : 'Bisiklet')
                      : route.transport}
                  </span>
                  {route.durationMin != null ? <span className="badge">~{route.durationMin} {lang === 'en' ? 'min' : 'dk'}</span> : null}
                  {route.theme ? <span className="badge">{route.theme}</span> : null}
                  {route.accessible ? <span className="badge">♿</span> : null}
                  {route.difficulty ? <span className="badge">{route.difficulty}</span> : null}
                </p>
              </div>
            </article>
            <button
              type="button"
              className="cta cta--small"
              onClick={() => onPreviewRoute(route.slug)}
              disabled={loading !== null}
            >
              {lang === 'en' ? 'Start this route' : 'Bu rotayı başlat'}
            </button>
          </li>
        );
      })}
    </ul>
    </section>
  );
}