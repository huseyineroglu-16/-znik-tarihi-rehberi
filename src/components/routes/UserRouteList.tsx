'use client';

import { useState } from 'react';
import type { LanguageCode, LatLng, TransportMode } from '@/lib/providers/types';
import type { NavigatorStop } from '@/components/route-navigator/navigator-core';
import {
  resolveStart,
  RouteBuilderSessionView,
  type NavigatorSession,
  type StartResolution,
} from '@/components/route-builder/RouteBuilderClient';

/**
 * UserRouteList — "Rotalarım" (geçici kullanıcı rotaları) bölümü
 * (spec §9.2 rota overlay kartı; §16.2 gizlilik).
 *
 * - Veri kaynağı: CityOverlayHost'un BELLEK-İÇİ React state'i (builder'dan
 *   "Rotayı Kaydet" ile iletilen seçimler). localStorage/sessionStorage/
 *   URL/DB/analytics/log YASAK (§16.2) — sayfa yenilendiğinde liste otomatik
 *   boşalır; SW cache'e DEĞER girmez (yalnız interaktif state).
 * - "Başlat": PredefinedRouteList deseni — resolveStart() (provider arkasında,
 *   tek atımlık GPS; izin reddi/timeout → rota İLK DURAKTAN başlar) ile
 *   NavigatorSession kurulur ve RouteBuilderSessionView sabit overlay'de
 *   (kendi MapView'i ile) canlı navigasyonu başlatır.
 * - "Sil": yalnız host bellek-içi state'inden kaldırır (onRemove(id)).
 * - Rota adı YALNIZ metin olarak render edilir (React escape; ad
 *   normalizeUserRouteName ile trim + ≤60 karakter doğrulanmıştır —
 *   dangerouslySetInnerHTML YASAK, HTML enjeksiyon yüzeyi yok).
 * - Durak sırası: kayıt anındaki `sites` dizi sırasıdır (builder'da sıralama
 *   UI'ı yok; sürükle-bırak kapsam dışı — mevcut davranış korunur).
 */

/** Bellek-içi kayıtlı geçici kullanıcı rotası (host state'inde yaşar). */
export interface SavedUserRoute {
  readonly id: string;
  readonly name: string;
  readonly stops: readonly NavigatorStop[];
  readonly transportMode: TransportMode;
}

/**
 * Kayıtlı rotadan NavigatorSession üretir (test edilebilir saf yardımcı —
 * PredefinedRouteList handleStart deseni): start yalnız konum çözüldüyse;
 * fallback'te rota ilk sıralı duraktan başlar.
 */
export function buildUserRouteSession(
  route: SavedUserRoute,
  resolution: StartResolution,
): NavigatorSession {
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
  citySlug,
  lang,
  approximate,
  center,
  zoom,
  onRemove,
}: {
  readonly routes: readonly SavedUserRoute[];
  readonly citySlug: string;
  readonly lang: LanguageCode;
  readonly approximate: boolean;
  readonly center: LatLng;
  readonly zoom: number;
  readonly onRemove: (id: string) => void;
}) {
  const [session, setSession] = useState<NavigatorSession | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);

  /** "Başlat": tek atımlık GPS (opsiyonel; hata → ilk duraktan başlar). */
  async function handleStart(route: SavedUserRoute): Promise<void> {
    if (startingId !== null || route.stops.length < 2) return;
    setStartingId(route.id);
    const resolution = await resolveStart();
    setStartingId(null);
    // Sonuç yalnız anlık oturum state'ine gider — saklanmaz (§16.2).
    setSession(buildUserRouteSession(route, resolution));
  }

  // Navigasyon oturumu aktif: PredefinedRouteList deseni (sabit overlay).
  if (session) {
    return (
      <div
        className="route-builder-overlay"
        style={{ position: 'fixed', inset: 0, zIndex: 50, background: '#fff' }}
      >
        <RouteBuilderSessionView
          citySlug={citySlug}
          lang={lang}
          center={center}
          zoom={zoom}
          approximate={approximate}
          cityMarkers={[]}
          session={session}
          onExit={() => setSession(null)}
        />
      </div>
    );
  }

  // Bellek-içi liste boşsa bölüm render EDİLMEZ (panel sade kalır; kayıtlı
  // rota yokken gizlilik gereği hiçbir yüzeyde kullanıcı rotası görünmez).
  if (routes.length === 0) return null;

  const title = lang === 'en' ? 'My routes' : 'Rotalarım';
  const startLabel = lang === 'en' ? 'Start' : 'Başlat';
  const removeLabel = lang === 'en' ? 'Delete' : 'Sil';
  const stopsLabel = lang === 'en' ? 'stops' : 'durak';
  const hint =
    lang === 'en'
      ? 'My routes are kept only for this page session and cleared on refresh.'
      : 'Rotalarım yalnız bu sayfa oturumunda saklanır; yenilemede silinir.';

  return (
    <section className="user-route-list" aria-label={title}>
      <h3 className="user-route-list__title">{title}</h3>
      <ul className="card-list user-route-list__items">
        {routes.map((route) => (
          <li key={route.id} className="user-route-item">
            <article className="card user-route-card">
              <div className="card__body">
                {/* Ad YALNIZ metin olarak render edilir (React escape). */}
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
                onClick={() => {
                  void handleStart(route);
                }}
                disabled={startingId !== null}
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
