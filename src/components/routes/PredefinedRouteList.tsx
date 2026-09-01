'use client';

import { useEffect, useState } from 'react';
import type { LanguageCode, LatLng, TransportMode } from '@/lib/providers/types';
import type { NavigatorStop } from '@/components/route-navigator/navigator-core';
import { RouteNavigator } from '@/components/route-navigator/RouteNavigator';
import { RouteBuilderSessionView, resolveStart, type NavigatorSession } from '@/components/route-builder/RouteBuilderClient';
import type { PublicRouteListItem } from '@/lib/api/public-queries';

/**
 * Ön tanımlı rotalar için etkileşimli liste (spec §9.2).
 *
 * Her kartta "Bu rotayı başlat" butonu bulunur. Tıklandığında:
 * 1. Rota detayı (duraklar) public API'den çekilir
 * 2. Kullanıcının GPS konumu alınır (başlangıç noktası)
 * 3. RouteNavigator (kendi MapView'i ile) canlı navigasyonu başlatır
 * 4. Başlangıç noktası kullanıcının konumudur (GPS yoksa ilk durak)
 */
interface RouteStopRef {
  order: number;
  site?: { slug: string; name: string; lat: number; lng: number };
  place?: { slug: string; name: string; lat: number; lng: number };
  photoPoint?: { name: string; lat: number; lng: number };
}

interface RouteDetailData {
  slug: string;
  name: string;
  transport: TransportMode;
  stops: RouteStopRef[];
}

async function fetchRouteDetail(citySlug: string, routeSlug: string, lang: LanguageCode): Promise<RouteDetailData | null> {
  const langParam = lang !== 'tr' ? `?lang=${lang}` : '';
  try {
    const res = await fetch(`/api/cities/${citySlug}/routes/${routeSlug}${langParam}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { route: RouteDetailData };
    return data.route;
  } catch { return null; }
}

function stopsToNavigatorStops(stops: RouteStopRef[]): NavigatorStop[] {
  const result: NavigatorStop[] = [];
  for (const stop of stops) {
    const ref = stop.site ?? stop.place ?? stop.photoPoint;
    if (!ref || typeof ref.lat !== 'number' || typeof ref.lng !== 'number') continue;
    const id = 'slug' in ref && typeof ref.slug === 'string' ? ref.slug : ref.name;
    result.push({ id, name: ref.name, lat: ref.lat, lng: ref.lng });
  }
  return result;
}

export function PredefinedRouteList({
  routes,
  citySlug,
  lang,
  approximate,
  center,
  zoom,
}: {
  readonly routes: readonly PublicRouteListItem[];
  readonly citySlug: string;
  readonly lang: LanguageCode;
  readonly approximate: boolean;
  readonly center: LatLng;
  readonly zoom: number;
}) {
  const [session, setSession] = useState<NavigatorSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleStart(routeSlug: string) {
    setLoading(true);
    setError(null);

    const detail = await fetchRouteDetail(citySlug, routeSlug, lang);
    if (!detail || detail.stops.length < 2) {
      setError('Rota yüklenemedi veya yetersiz durak.');
      setLoading(false);
      return;
    }

    const resolution = await resolveStart();
    setSession({
      stops: stopsToNavigatorStops(detail.stops),
      transportMode: detail.transport,
      ...(resolution.kind === 'located' ? { start: resolution.start } : {}),
      locationFallback: resolution.kind === 'fallback',
    });
    setLoading(false);
  }

  function handleExit() {
    setSession(null);
    setError(null);
  }

  // Navigasyon oturumu aktif: RouteBuilderSessionView (kendi MapView + RouteNavigator)
  if (session) {
    return (
      <div className="route-builder-overlay" style={{ position: 'fixed', inset: 0, zIndex: 50, background: '#fff' }}>
        <RouteBuilderSessionView
          citySlug={citySlug}
          lang={lang}
          center={center}
          zoom={zoom}
          approximate={approximate}
          cityMarkers={[]}
          session={session}
          onExit={handleExit}
        />
      </div>
    );
  }

  // Yükleniyor
  if (loading) {
    return <p className="route-navigator__loading" role="status">{lang === 'en' ? 'Loading route…' : 'Rota hazırlanıyor…'}</p>;
  }

  // Hata
  if (error) {
    return (
      <div>
        <p className="route-navigator__error" role="alert">{error}</p>
        <button type="button" onClick={() => setError(null)}>
          {lang === 'en' ? 'Back' : 'Geri'}
        </button>
      </div>
    );
  }

  // Rota listesi
  if (routes.length === 0) {
    return <p className="empty-state">{lang === 'en' ? 'No routes yet.' : 'Henüz rota yok.'}</p>;
  }

  return (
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
              onClick={() => handleStart(route.slug)}
              disabled={loading}
            >
              {lang === 'en' ? 'Start this route' : 'Bu rotayı başlat'}
            </button>
          </li>
        );
      })}
    </ul>
  );
}