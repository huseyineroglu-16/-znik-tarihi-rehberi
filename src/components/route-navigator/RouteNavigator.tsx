'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { MapUserLocationView } from '@/components/map/MapView';
import type {
  BBox,
  GeolocationOptions,
  GeolocationUpdate,
  LanguageCode,
  LatLng,
  MapMarkerData,
  RouteLineData,
  TransportMode,
  Unsubscribe,
} from '@/lib/providers/types';
import {
  createRouteNavigatorController,
  OptimizeInvalidResponseError,
  OptimizeServiceError,
  OptimizeTransportError,
  parseOptimizeResponse,
  parseSafeErrorMessage,
  routeBounds,
  type NavigatorStop,
  type OptimizeRequestBody,
  type ParsedOptimizeResponse,
  type RouteNavigatorController,
  type RouteNavigatorState,
} from './navigator-core';

/**
 * RouteNavigator — iki aşamalı rota akışı: ÖNİZLEME → TUR (spec §8.3;
 * map-3d-pwa sahipliği, public-web sayfa kabuğuna gömülür).
 *
 * HARİTA LİFT'İ (tek harita akışı): RouteNavigator KENDİ MapView'ini
 * render ETMEZ — panel (bilgiler/duraklar/düğmeler/durumlar) olur ve
 * harita prop'larını (markers/routeLines/userLocation/fitBounds/
 * focusUserLocation) render-prop (`children`) üzerinden PARENT'a
 * declarative YÜZEYLENEREK ödünç verilir. Böylece seçim → önizleme →
 * canlı navigasyon aynı harita örneğinde ilerler (remount YOK) ve
 * navigator state'i harita sunumundan AYRI test edilebilir.
 *
 * Aşama 1 — Önizleme (navigation: 'idle'): mount'ta rota hesaplanır;
 * parent, yüzeylenen fitBounds (routeBounds(plan, start)) ile TÜM
 * ROTAYI haritaya sığdırır. Panel: durak sırası, metrikler, "Tura
 * Başla". start YOKSA rota İLK SIRALI DURAKTAN başlar (server
 * semantiği; GPS reddi akışı BLOKLANMAZ — locationFallback notu).
 * Aşama 2 — Tur (navigation: 'active'): izin just-in-time istenir,
 * GPS izlemesi başlar; panel KAPANIR, yerine kompakt üst bar gelir
 * (kalan mesafe + "Durdur" + "Navigasyondan çık"); İLK konum
 * düzeltmesinde harita kullanıcı konumuna flyTo ile yaklaşır
 * (focusUserLocation — odak başına BİR kez; fitBounds'dan SONRA).
 *
 * Güvenlik/gizlilik modeli:
 *  - Optimizasyon otoritesi SERVER'dır (POST /api/routes/optimize; §8.5):
 *    durak sayısı/koordinat/transport doğrulaması orada yapılır; client
 *    yanıtı da şekil-doğrulamadan geçer (bozuk şema → güvenli hata).
 *  - Konum (§16.2): foreground erişim YALNIZ provider arkasında
 *    (registry.geolocation — doğrudan browser API YASAK); start yalnızca
 *    anlık optimize isteğinde kullanılır; veri saklanmaz, analytics'e
 *    yazılmaz, storage'a/URL'ye YAZILMAZ.
 *  - Hata zarfları ayrıştırılır: HTTP hatası → server'ın güvenli mesajı;
 *    fetch hatası → offline mesajı; GPS reddi → açık mesaj + statik rota.
 *  - UI metinleri textContent ile render edilir (HTML injection yüzeyi
 *    yok); inline style YASAK — tüm görünümler globals.css sınıflarıyla.
 *  - approximate (local provider) → "Yaklaşık rota" etiketi + canlı
 *    navigasyon KAPALI (statik çizgi + konum markerı; off-route yok).
 *    Gizlilik notu yalnızca approximate OLMAYAN modda gösterilir (local
 *    sağlayıcıda koordinatlar dışarı İLETİLMEZ — yanlış bilgilendirme
 *    verilmez; docs/adr/ADR-0010).
 */

export interface RouteNavigatorProps {
  readonly citySlug: string;
  readonly lang: LanguageCode;
  readonly stops: readonly NavigatorStop[];
  /**
   * OPSİYONEL başlangıç konumu (gerçek GPS). Verilmezse rota ilk sıralı
   * duraktan başlar (server semantiği); `rn-start` markerı YALNIZ start
   * VARSA render edilir.
   */
  readonly start?: LatLng;
  readonly transportMode: TransportMode;
  /** true → local provider (yaklaşık rota); canlı navigasyon kapalı. */
  readonly approximate: boolean;
  /** GPS alınamadı → "rota ilk duraktan başlar" UI bilgilendirmesi. */
  readonly locationFallback?: boolean;
  readonly onExit?: () => void;
  /** Opsiyonel: rota hazırken "Rotayı Kaydet" butonu (kullanıcı rotaları).
   *  Kullanıcının girdiği ad ile çağrılır. */
  readonly onSaveRoute?: ((name: string) => void) | undefined;
  /**
   * Harita lift'i: parent (RouteBuilderClient) MapView'ini bu render-prop
   * ile render eder; map prop'ları Navigator'dan ödünç alınır.
   */
  readonly children?: (mapProps: RouteNavigatorMapProps) => ReactNode;
}

// ═══════════════ API bağlantısı (fetch sarmalayıcı) ═══════════════

async function fetchOptimize(
  body: OptimizeRequestBody,
): Promise<ParsedOptimizeResponse> {
  let response: Response;
  try {
    response = await fetch('/api/routes/optimize', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    });
  } catch {
    // fetch hatası (offline/DNS) → transport zarfı; kullanıcıya offline mesajı.
    throw new OptimizeTransportError();
  }
  const raw: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new OptimizeServiceError(parseSafeErrorMessage(raw));
  }
  const parsed = parseOptimizeResponse(raw);
  if (!parsed) {
    // Bozuk/beklenmeyen şema → güvenli generic hata (§8.2 fail-closed).
    throw new OptimizeInvalidResponseError();
  }
  return parsed;
}

/**
 * registry.geolocation.watch sarmalayıcısı — registry dinamik import edilir
 * (mapbox-gl chunk'ı navigasyon başlatılmadan yüklenmez; MapView deseni).
 */
async function watchViaRegistry(
  onUpdate: (update: GeolocationUpdate) => void,
  options?: GeolocationOptions,
): Promise<Unsubscribe> {
  const { getProviderRegistry } = await import('@/lib/providers/registry');
  return getProviderRegistry().geolocation.watch(onUpdate, options);
}

// ═══════════════ Etiketler (i18n whitelist: tr/en — ADR-0005) ═══════════════

interface NavigatorLabels {
  readonly title: string;
  readonly loading: string;
  readonly retry: string;
  readonly errorRouting: string;
  readonly errorOffline: string;
  readonly gpsDenied: string;
  readonly gpsUnavailable: string;
  readonly gpsUnsupported: string;
  readonly approximate: string;
  readonly privacyNote: string;
  readonly privacyNoteWithStart: string;
  readonly locationFallbackNote: string;
  readonly totalDistance: string;
  readonly totalDuration: string;
  readonly remainingDistance: string;
  readonly stopsTitle: string;
  readonly passed: string;
  readonly startPoint: string;
  readonly startButton: string;
  readonly resumeButton: string;
  readonly stopButton: string;
  readonly navigationActive: string;
  readonly rerouting: string;
  readonly rerouteError: string;
  readonly exit: string;
  readonly liveLoading: string;
  readonly liveReady: string;
  readonly liveStopped: string;
}

const LABELS: Readonly<Record<LanguageCode, NavigatorLabels>> = {
  tr: {
    title: 'Canlı rota navigasyonu',
    loading: 'Rota hesaplanıyor…',
    retry: 'Yeniden dene',
    errorRouting: 'Rota hesaplanamadı. Lütfen tekrar deneyin.',
    errorOffline:
      'İnternet bağlantısı kurulamadı. Bağlantınızı kontrol edip tekrar deneyin.',
    gpsDenied:
      'Konum izni reddedildi. Rota haritada statik olarak gösterilmeye devam eder.',
    gpsUnavailable: 'Konum bilgisi alınamıyor; rota statik kalır.',
    gpsUnsupported: 'Bu cihazda canlı konum desteği yok; rota statik kalır.',
    approximate: 'Yaklaşık rota (kuş uçuşu mesafe)',
    privacyNote:
      'Rota hesabı için durak koordinatları Mapbox\u2019a iletilir.',
    privacyNoteWithStart:
      'Rota hesabı için durak koordinatları ve başlangıç konumunuz Mapbox\u2019a iletilir; konumunuz saklanmaz.',
    locationFallbackNote:
      'Konum alınamadı; rota ilk duraktan başlar.',
    totalDistance: 'Toplam mesafe',
    totalDuration: 'Tahmini süre',
    remainingDistance: 'Kalan mesafe',
    stopsTitle: 'Durak sırası',
    passed: 'geçildi',
    startPoint: 'Başlangıç',
    startButton: 'Tura Başla',
    resumeButton: 'Devam et',
    stopButton: 'Durdur',
    navigationActive: 'Canlı navigasyon açık',
    rerouting: 'Rota yeniden hesaplanıyor…',
    rerouteError:
      'Rota güncellenemedi; mevcut rota gösterilmeye devam ediyor.',
    exit: 'Navigasyondan çık',
    liveLoading: 'Rota hesaplanıyor',
    liveReady: 'Rota hazır',
    liveStopped: 'Navigasyon durduruldu',
  },
  en: {
    title: 'Live route navigation',
    loading: 'Calculating route…',
    retry: 'Try again',
    errorRouting: 'Route could not be calculated. Please try again.',
    errorOffline:
      'No internet connection. Check your connection and try again.',
    gpsDenied:
      'Location permission denied. The route stays static on the map.',
    gpsUnavailable: 'Location unavailable; the route stays static.',
    gpsUnsupported: 'Live location is not supported on this device; the route stays static.',
    approximate: 'Approximate route (as-the-crow-flies distance)',
    privacyNote: 'Stop coordinates are sent to Mapbox for route calculation.',
    privacyNoteWithStart:
      'Stop coordinates and your start location are sent to Mapbox for route calculation; your location is never stored.',
    locationFallbackNote:
      'Location unavailable; the route starts from the first stop.',
    totalDistance: 'Total distance',
    totalDuration: 'Estimated time',
    remainingDistance: 'Remaining distance',
    stopsTitle: 'Stop order',
    passed: 'passed',
    startPoint: 'Start',
    startButton: 'Start tour',
    resumeButton: 'Resume',
    stopButton: 'Stop',
    navigationActive: 'Live navigation on',
    rerouting: 'Recalculating route…',
    rerouteError: 'Route update failed; the current route is kept.',
    exit: 'Exit navigation',
    liveLoading: 'Calculating route',
    liveReady: 'Route ready',
    liveStopped: 'Navigation stopped',
  },
};

function formatDistance(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters)} m`;
}

function formatDuration(minutes: number, lang: LanguageCode): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) return lang === 'en' ? `${rest} min` : `${rest} dk`;
  if (rest === 0) return lang === 'en' ? `${hours} h` : `${hours} sa`;
  return lang === 'en' ? `${hours} h ${rest} min` : `${hours} sa ${rest} dk`;
}

// ═══════════════ Harita prop'ları (parent'a ödünç verilen görünüm) ═══════════════

/**
 * Parent'ın MapView'ine geçirilecek declarative harita prop'ları.
 * Markerlar YALNIZ published props verisinden üretilir (metadata primitif
 * — §11.2); rota çizgisi/konum/fitBounds Navigator durumundan türetilir.
 */
export interface RouteNavigatorMapProps {
  readonly markers: readonly MapMarkerData[];
  readonly routeLines: readonly RouteLineData[];
  readonly userLocation: MapUserLocationView | null;
  readonly focusUserLocation: boolean;
  /** Önizleme fitBounds'u: rota geometrisi (+start) → BBox; plan yoksa null. */
  readonly fitBounds: BBox | null;
}

/**
 * Navigator durumundan harita prop'larını üreten SAF yardımcı
 * (render-prop ile aynı veri; DOM'suz test edilebilir).
 * `rn-start` markerı YALNIZ start VERİLDİYSE üretilir.
 */
export function buildNavigatorMapProps(input: {
  readonly lang: LanguageCode;
  readonly stops: readonly NavigatorStop[];
  readonly start?: LatLng | undefined;
  readonly state: RouteNavigatorState;
}): RouteNavigatorMapProps {
  const markers: MapMarkerData[] = [];
  // rn-start marker'ı YOK: başlangıç noktası userLocation (mavi daire) ile
  // gösterilir veya GPS henüz yokken rotanın ilk noktası yeterlidir.
  for (const stop of input.stops) {
    markers.push({
      id: `rn-stop-${stop.id}`,
      position: { lat: stop.lat, lng: stop.lng },
      title: stop.name,
      kind: 'site',
      icon: 'site',
      metadata: {},
    });
  }

  const plan = input.state.plan;
  const routeLines: RouteLineData[] =
    plan && plan.routeLinePoints.length >= 2
      ? [
          {
            id: 'rn-route',
            points: plan.routeLinePoints,
            role: 'active' as const,
          },
        ]
      : [];

  // userLocation: GPS aktifse gerçek konum (heading ile — üçgen);
  // GPS DEĞİLSE (preview/stopped) ve start varsa sentetik mavi daire (heading YOK).
  const userLocation: MapUserLocationView | null = input.state.userLocation
    ? {
        position: input.state.userLocation.position,
        ...(input.state.userLocation.accuracyMeters !== undefined
          ? { accuracyMeters: input.state.userLocation.accuracyMeters }
          : {}),
        ...(input.state.userLocation.headingDeg !== undefined
          ? { headingDeg: input.state.userLocation.headingDeg }
          : {}),
      }
    : input.start !== undefined
      ? { position: input.start } // sentetik mavi daire (heading yok)
      : null;

  return {
    markers,
    routeLines,
    userLocation,
    focusUserLocation: input.state.navigation === 'active',
    fitBounds: routeBounds(plan, input.start),
  };
}

// ═══════════════ Sunum katmanı (test edilebilir; durumsuz panel) ═══════════════

export interface RouteNavigatorViewProps {
  readonly citySlug: string;
  readonly lang: LanguageCode;
  readonly start?: LatLng;
  readonly approximate: boolean;
  readonly locationFallback?: boolean;
  readonly state: RouteNavigatorState;
  readonly onStart: () => void;
  readonly onStop: () => void;
  readonly onRetry: () => void;
  readonly onExit?: (() => void) | undefined;
  readonly onSaveRoute?: ((name: string) => void) | undefined;
}

/**
 * Sunum katmanı — davranış çekirdeğinden (navigator-core) gelen durumla
 * PANELİ render eder (harita YOK — parent'a lift edildi).
 * navigation 'active' → tam panel KAPALI, kompakt üst bar (kalan mesafe +
 * Durdur/Çık); 'idle'/'stopped' → bilgi paneli (önizleme/durduruldu).
 */
export function RouteNavigatorView({
  citySlug,
  lang,
  start,
  approximate,
  locationFallback = false,
  state,
  onStart,
  onStop,
  onRetry,
  onExit,
  onSaveRoute,
}: RouteNavigatorViewProps) {
  const [saveName, setSaveName] = useState('');
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const labels = LABELS[lang];

  useEffect(() => {
    if (!savedMessage) return;
    const timer = setTimeout(() => setSavedMessage(null), 2500);
    return () => clearTimeout(timer);
  }, [savedMessage]);
  const plan = state.plan;
  const showApproximateLabel = approximate || plan?.approximate === true;
  const navigationActive = state.navigation === 'active';

  // aria-live duyurusu: yüklenme/hazır/durduruldu (ekran okuyucu durumu).
  let liveMessage = labels.liveLoading;
  if (state.status === 'ready') {
    liveMessage = state.rerouting
      ? labels.rerouting
      : navigationActive
        ? labels.navigationActive
        : state.navigation === 'stopped'
          ? labels.liveStopped
          : labels.liveReady;
  }

  // ─── Tur aktif: kompakt yüzen HUD kapsülü (harita açık; mini rozet + kontroller) ───
  if (navigationActive) {
    return (
      <section
        className="route-navigator__bar"
        aria-label={labels.title}
        data-navigator-bar={citySlug}
      >
        <p className="route-navigator__live" role="status" aria-live="polite">
          {liveMessage}
        </p>
        <div className="route-navigator__hud">
          <div className="route-navigator__bar-metric">
            <span className="route-navigator__bar-dot" aria-hidden="true" />
            <span className="route-navigator__bar-distance">
              {state.remainingDistanceMeters !== null
                ? formatDistance(state.remainingDistanceMeters)
                : labels.navigationActive}
            </span>
          </div>
          <div className="route-navigator__bar-controls">
            <button
              type="button"
              className="route-navigator__btn route-navigator__btn--stop"
              onClick={onStop}
              title={labels.stopButton}
              aria-label={labels.stopButton}
            >
              {labels.stopButton}
            </button>
            {onExit ? (
              <button
                type="button"
                className="route-navigator__exit route-navigator__btn route-navigator__btn--exit"
                onClick={onExit}
                title={labels.exit}
                aria-label={labels.exit}
              >
                {labels.exit}
              </button>
            ) : null}
          </div>
        </div>
        {state.rerouting ? (
          <p className="route-navigator__rerouting" role="status">
            {labels.rerouting}
          </p>
        ) : null}
        {state.rerouteError !== null ? (
          <p className="route-navigator__reroute-error" role="alert">
            {labels.rerouteError}
          </p>
        ) : null}
        {state.gps === 'unavailable' ? (
          <p className="route-navigator__gps-error" role="alert">
            {labels.gpsUnavailable}
          </p>
        ) : null}
      </section>
    );
  }

  // ─── Önizleme / durduruldu: tam bilgi paneli ───
  return (
    <>
      <p className="route-navigator__live" role="status" aria-live="polite">
        {liveMessage}
      </p>

      <div className="route-navigator__panel">
        {state.status === 'loading' ? (
          <p className="route-navigator__loading" role="status">
            {labels.loading}
          </p>
        ) : null}

        {state.status === 'error' ? (
          <div className="route-navigator__error" role="alert">
            <p>
              {state.error?.kind === 'offline'
                ? labels.errorOffline
                : state.error?.kind === 'routing' && state.error.message !== null
                  ? state.error.message
                  : labels.errorRouting}
            </p>
            <button
              type="button"
              className="route-navigator__btn route-navigator__btn--retry"
              onClick={onRetry}
            >
              {labels.retry}
            </button>
          </div>
        ) : null}

        {state.status === 'ready' && plan ? (
          <>
            {showApproximateLabel ? (
              <p className="route-navigator__approximate">{labels.approximate}</p>
            ) : start !== undefined ? (
              <p className="route-navigator__privacy">
                {labels.privacyNoteWithStart}
              </p>
            ) : (
              <p className="route-navigator__privacy">{labels.privacyNote}</p>
            )}
            {locationFallback ? (
              <p className="route-navigator__notice" role="status">
                {labels.locationFallbackNote}
              </p>
            ) : null}

            <dl className="route-navigator__metrics">
              <div>
                <dt>{labels.totalDistance}</dt>
                <dd>{formatDistance(plan.totalDistanceMeters)}</dd>
              </div>
              <div>
                <dt>{labels.totalDuration}</dt>
                <dd>{formatDuration(plan.totalDurationMin, lang)}</dd>
              </div>
              {state.remainingDistanceMeters !== null ? (
                <div>
                  <dt>{labels.remainingDistance}</dt>
                  <dd>{formatDistance(state.remainingDistanceMeters)}</dd>
                </div>
              ) : null}
            </dl>

            <div className="route-navigator__controls">
              {/* Önizlemede "Tura Başla"; durdurulduysa "Devam et"
                  (aktif turda bu panel render edilmez — kompakt bar). */}
              <button
                type="button"
                className="route-navigator__btn route-navigator__btn--start"
                onClick={onStart}
              >
                {state.navigation === 'stopped'
                  ? labels.resumeButton
                  : labels.startButton}
              </button>
              {onExit ? (
                <button
                  type="button"
                  className="route-navigator__exit route-navigator__btn route-navigator__btn--exit"
                  onClick={onExit}
                >
                  {labels.exit}
                </button>
              ) : null}
            </div>

            {onSaveRoute ? (
              <div className="route-navigator__save">
                <input
                  type="text"
                  className="route-navigator__save-input"
                  placeholder={lang === 'en' ? 'Route name…' : 'Rota adı…'}
                  maxLength={60}
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                />
                <button
                  type="button"
                  className="route-navigator__btn route-navigator__btn--save"
                  disabled={saveName.trim().length === 0}
                  onClick={() => {
                    const name = saveName.trim();
                    if (name.length > 0) {
                      onSaveRoute(name);
                      setSaveName('');
                      setSavedMessage(name);
                    }
                  }}
                >
                  {lang === 'en' ? 'Save Route' : 'Rotayı Kaydet'}
                </button>
              </div>
            ) : null}
            {savedMessage ? (
              <p className="route-navigator__saved" role="status">
                {lang === 'en'
                  ? `"${savedMessage}" saved ✓`
                  : `"${savedMessage}" kaydedildi ✓`}
              </p>
            ) : null}

            {state.rerouting ? (
              <p className="route-navigator__rerouting" role="status">
                {labels.rerouting}
              </p>
            ) : null}
            {state.rerouteError !== null ? (
              <p className="route-navigator__reroute-error" role="alert">
                {labels.rerouteError}
              </p>
            ) : null}
            {state.gps === 'denied' ? (
              <p className="route-navigator__gps-error" role="alert">
                {labels.gpsDenied}
              </p>
            ) : null}
            {state.gps === 'unavailable' ? (
              <p className="route-navigator__gps-error" role="alert">
                {labels.gpsUnavailable}
              </p>
            ) : null}
            {state.gps === 'unsupported' ? (
              <p className="route-navigator__gps-error" role="alert">
                {labels.gpsUnsupported}
              </p>
            ) : null}

            <div className="route-navigator__stops">
              <h3>{labels.stopsTitle}</h3>
              <ol>
                {plan.orderedStops.map((stop, index) => {
                  const passed = index < state.passedCount;
                  return (
                    <li
                      key={stop.id}
                      className={
                        passed ? 'route-navigator__stop route-navigator__stop--passed' : 'route-navigator__stop'
                      }
                    >
                      <span>{stop.name}</span>
                      {passed ? (
                        <span className="route-navigator__passed">
                          {' '}
                          ({labels.passed})
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </div>
          </>
        ) : null}
      </div>
    </>
  );
}

// ═══════════════ Davranışlı bileşen ═══════════════

export function RouteNavigator(props: RouteNavigatorProps) {
  const controllerRef = useRef<RouteNavigatorController | null>(null);
  if (controllerRef.current === null) {
    // Kurulum yan etkisizdir (fetch/watch yalnız mount()/start()'ta).
    controllerRef.current = createRouteNavigatorController(
      {
        stops: props.stops,
        ...(props.start !== undefined ? { start: props.start } : {}),
        transportMode: props.transportMode,
        approximate: props.approximate,
      },
      { optimize: fetchOptimize, watch: watchViaRegistry },
    );
  }
  const controller = controllerRef.current;

  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getState,
    // SSR anlık görüntüsü: ilk render loading'dir (fetch yalnız effect'te).
    controller.getState,
  );

  useEffect(() => {
    controller.mount();
    return () => controller.destroy();
  }, [controller]);

  // Harita prop'ları parent'a ödünç verilir (render-prop; harita lift'i).
  const mapProps = buildNavigatorMapProps({
    lang: props.lang,
    stops: props.stops,
    start: props.start,
    state,
  });

  return (
    <section
      className="route-navigator"
      aria-label={LABELS[props.lang].title}
      data-route-navigator={props.citySlug}
    >
      {props.children ? props.children(mapProps) : null}
      <RouteNavigatorView
        citySlug={props.citySlug}
        lang={props.lang}
        start={props.start}
        approximate={props.approximate}
        locationFallback={props.locationFallback}
        state={state}
        onStart={() => controller.start()}
        onStop={() => controller.stop()}
        onRetry={() => controller.retry()}
        onExit={props.onExit}
        onSaveRoute={props.onSaveRoute}
      />
    </section>
  );
}
