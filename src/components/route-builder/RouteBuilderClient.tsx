'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { MapView } from '@/components/map/MapView';
import { RouteNavigator } from '@/components/route-navigator/RouteNavigator';
import type { NavigatorStop } from '@/components/route-navigator/navigator-core';
import type {
  LanguageCode,
  LatLng,
  MapMarkerData,
  MapModelPlacement,
  TransportMode,
} from '@/lib/providers/types';

/**
 * Rota oluşturucu — CLIENT COMPONENT (spec §9.2 /{city}/rota/olustur, §7.10).
 *
 * Tek haritalı akış (onaylı mimari plan):
 *  - SEÇİM: full-viewport MapView (şehir markerları — published-only) +
 *    üstünde mobil-friendly sheet (seçim formu korunur).
 *  - "Rotayı Oluştur": registry.geolocation.getCurrent (dinamik import,
 *    provider arkasında, ~8sn istemci üst sınırı). Konum VARSA start =
 *    konum; reddi/timeout/desteklenmeyen → start YOK + UI bilgilendirmesi
 *    ("rota ilk duraktan başlar") — rota BLOKLANMAZ.
 *  - ÖNİZLEME + CANLI NAVİGASYON: RouteNavigator panel olur; MapView
 *    RouteNavigator'ın render-prop'u ile AYNI harita örneğinde kalır
 *    (remount YOK); önizlemede fitBounds tüm rotayı gösterir.
 *
 * Güvenlik/gizlilik modeli:
 *  - Seçim ve start konumu YALNIZCA client-side React state'te tutulur;
 *    DB'ye/analytics'e/loga YAZILMAZ. §16.2: konum yalnız anlık istekte
 *    kullanılır — storage (localStorage/sessionStorage), URL ve log YASAK.
 *  - Optimizasyon otoritesi SERVER'dır (§8.5): durak sayısı 2..25, lat/lng
 *    range, transport whitelist ve bilinmeyen alan reddi /api/routes/optimize
 *    tarafında doğrulanır. Client verisi güvenilmez; geçersiz koordinatlı
 *    eser durak listesine ALINMAZ (fail-closed erken UX geri bildirimi).
 *  - Ulaşım modu sabit whitelist'tir (walking/car/bike — §7.10; değerler
 *    kanonik TransportMode kontratıyla `satisfies` ile kilitlenir);
 *    serbest metin YOK.
 *  - Gizlilik notu (Mapbox'a iletim — ADR-0010) yalnızca mapbox-directions
 *    sağlayıcı modunda gösterilir; local sağlayıcıda koordinatlar dışarı
 *    İLETİLMEZ (yanlış bilgilendirme YOK).
 *  - Client component'e secret GEÇMEZ (§9.1); prop'lar yalnız published
 *    server sorgusundan türetilmiş görünen verilerdir (koordinatlar public
 *    içerik parçasıdır, secret değildir).
 */

const TRANSPORT_OPTIONS = [
  { value: 'walking', labelTr: 'Yürüyerek', labelEn: 'Walking' },
  { value: 'car', labelTr: 'Araçla', labelEn: 'Car' },
  { value: 'bike', labelTr: 'Bisikletle', labelEn: 'Bike' },
] as const satisfies readonly {
  value: TransportMode;
  labelTr: string;
  labelEn: string;
}[];

type TransportOption = (typeof TRANSPORT_OPTIONS)[number]['value'];

/** §8.3 sunucu sınırları (otorite server; client yalnız erken UX geri bildirimi verir). */
const MIN_STOPS = 2;
const MAX_STOPS = 25;

/**
 * Tek atımlık konum isteği istemci üst sınırı (~8sn): sağlayıcı timeout'u
 * (permission prompt + ilk fix) aşılırsa akış start'sız devam eder —
 * "Rotayı Oluştur" asılı KALMAZ.
 */
export const CURRENT_POSITION_TIMEOUT_MS = 8000;

export interface RouteBuilderSite {
  slug: string;
  name: string;
  /**
   * Koordinatlar YALNIZ published server sorgusundan gelir (public içerik).
   * Sayfa henüz lat/lng aktarmıyorsa alanlar yoktur ve o eser optimize
   * durağı OLAMAZ (fail-closed); server validasyonu yine de otoritedir.
   */
  lat?: number;
  lng?: number;
}

/** Yayınlanmış eser koordinatını doğrular; geçersizse null (fail-closed). */
function sitePosition(site: RouteBuilderSite): { lat: number; lng: number } | null {
  if (
    typeof site.lat === 'number' &&
    typeof site.lng === 'number' &&
    Number.isFinite(site.lat) &&
    Number.isFinite(site.lng) &&
    site.lat >= -90 &&
    site.lat <= 90 &&
    site.lng >= -180 &&
    site.lng <= 180
  ) {
    return { lat: site.lat, lng: site.lng };
  }
  return null;
}

/**
 * Seçili eserleri Navigator duraklarına çevirir (test edilebilir saf
 * yardımcı): seçili OLMAYAN ve koordinatı geçersiz olan eserler
 * ATLANIR (fail-closed — uydurma/bozuk durak Navigator'a girmez).
 */
export function toNavigatorStops(
  sites: readonly RouteBuilderSite[],
  selected: ReadonlySet<string>,
): NavigatorStop[] {
  const stops: NavigatorStop[] = [];
  for (const site of sites) {
    if (!selected.has(site.slug)) continue;
    const position = sitePosition(site);
    if (!position) continue;
    stops.push({
      id: site.slug,
      name: site.name,
      lat: position.lat,
      lng: position.lng,
    });
  }
  return stops;
}

// ═══════════════ Tek atımlık konum çözümü (provider arkasında — §16.2) ═══════════════

export type StartResolution =
  | { readonly kind: 'located'; readonly start: LatLng }
  | { readonly kind: 'fallback' };

/**
 * "Rotayı Oluştur" anında tek atımlık konum isteği — registry dinamik
 * import edilir (mapbox-gl chunk'ı istenmeden yüklenmez; MapView deseni)
 * VE konum YALNIZCA provider arkasında okunur (doğrudan browser API YASAK).
 * Her hata yolu (izin reddi/timeout/desteklenmeyen/geçersiz koordinat)
 * → fallback: rota İLK DURAKTAN başlar, akış BLOKLANMAZ. Sonuç yalnız
 * anlık oturum state'ine gider — saklanmaz (§16.2).
 */
export async function resolveStart(): Promise<StartResolution> {
  try {
    const { getProviderRegistry } = await import('@/lib/providers/registry');
    const geolocation = getProviderRegistry().geolocation;
    if (!geolocation.isSupported()) return { kind: 'fallback' };
    const read = await geolocation.getCurrent({
      timeoutMs: CURRENT_POSITION_TIMEOUT_MS,
      highAccuracy: true,
    });
    // navigator-core.ts isValidLatLng eşdeğeri WGS84 aralık kontrolü:
    // NaN/Infinity VE aralık dışı (lat ±90, lng ±180) GPS okumaları
    // reddedilir → fallback (rota ilk duraktan başlar, hata ekranı YOK).
    if (
      Number.isFinite(read.position.lat) &&
      Number.isFinite(read.position.lng) &&
      read.position.lat >= -90 &&
      read.position.lat <= 90 &&
      read.position.lng >= -180 &&
      read.position.lng <= 180
    ) {
      return {
        kind: 'located',
        start: { lat: read.position.lat, lng: read.position.lng },
      };
    }
    return { kind: 'fallback' };
  } catch {
    // İzin reddi / timeout / position_unavailable / beklenmeyen hata →
    // start YOK; kullanıcı bilgilendirilir, rota ilk duraktan başlar.
    return { kind: 'fallback' };
  }
}

/** Aktif navigasyon oturumu — başlatma anındaki seçimin anlık görüntüsü. */
export interface NavigatorSession {
  readonly stops: readonly NavigatorStop[];
  readonly transportMode: TransportOption;
  /** Gerçek GPS başlangıcı; yoksa rota ilk sıralı duraktan başlar. */
  readonly start?: LatLng;
  /** GPS alınamadı → UI bilgilendirmesi ("rota ilk duraktan başlar"). */
  readonly locationFallback: boolean;
}

/**
 * Rota durakları ile şehir markerlarını birleştirir.
 * Rota durakları (rn-stop-*) rota sırasını ve ikonunu korur;
 * seçilen durakların şehir markerlarındaki duplicate kayıtları elenirken,
 * haritadaki diğer tüm tarihi eserler (site:*), kafeler, restoranlar ve
 * fotoğraf noktaları simgeleriyle yerinde kalır.
 */
export function mergeRouteMarkers(
  cityMarkers: readonly MapMarkerData[],
  navigatorMarkers: readonly MapMarkerData[],
): MapMarkerData[] {
  const stopSlugs = new Set<string>();
  for (const nm of navigatorMarkers) {
    if (nm.id.startsWith('rn-stop-')) {
      stopSlugs.add(nm.id.slice('rn-stop-'.length));
    }
  }

  const cityMarkerBySlug = new Map<string, MapMarkerData>();
  for (const cm of cityMarkers) {
    if (cm.id.startsWith('site:')) {
      cityMarkerBySlug.set(cm.id.slice('site:'.length), cm);
    }
  }

  const filteredCityMarkers = cityMarkers.filter((cm) => {
    if (cm.id.startsWith('site:')) {
      const slug = cm.id.slice('site:'.length);
      return !stopSlugs.has(slug);
    }
    return true;
  });

  const enrichedNavigatorMarkers = navigatorMarkers.map((nm) => {
    if (nm.id.startsWith('rn-stop-')) {
      const slug = nm.id.slice('rn-stop-'.length);
      const match = cityMarkerBySlug.get(slug);
      if (match && match.metadata && Object.keys(match.metadata).length > 0) {
        return {
          ...nm,
          metadata: { ...match.metadata, ...nm.metadata },
        };
      }
    }
    return nm;
  });

  return [...filteredCityMarkers, ...enrichedNavigatorMarkers];
}

// ═══════════════ Oturum görünümü (test edilebilir ayrık bileşen) ═══════════════

/**
 * Oturum aşaması: RouteNavigator (panel) + render-prop ile ÖDÜNÇ harita
 * prop'ları; MapView bu bileşen ağacında kararlı konumda kalır — önizleme →
 * "Tura Başla" → canlı navigasyon aynı harita ÖRNEĞİNDE ilerler.
 */
export function RouteBuilderSessionView({
  citySlug,
  lang,
  center,
  zoom,
  approximate,
  cityMarkers,
  cityModels = [],
  session,
  onExit,
}: {
  citySlug: string;
  lang: LanguageCode;
  center: LatLng;
  zoom: number;
  approximate: boolean;
  cityMarkers: readonly MapMarkerData[];
  cityModels?: readonly MapModelPlacement[];
  session: NavigatorSession;
  onExit: () => void;
}): ReactNode {
  const label =
    lang === 'en' ? 'Route navigation map' : 'Rota navigasyon haritası';
  return (
    <RouteNavigator
      citySlug={citySlug}
      lang={lang}
      stops={session.stops}
      {...(session.start !== undefined ? { start: session.start } : {})}
      transportMode={session.transportMode}
      approximate={approximate}
      locationFallback={session.locationFallback}
      onExit={onExit}
    >
      {(map) => (
        <div className="route-builder-flow__map">
          <MapView
            citySlug={citySlug}
            center={center}
            zoom={zoom}
            lang={lang}
            markers={mergeRouteMarkers(cityMarkers, map.markers)}
            models={cityModels}
            routeLines={map.routeLines}
            userLocation={map.userLocation}
            focusUserLocation={map.focusUserLocation}
            fitBounds={map.fitBounds}
            label={label}
          />
        </div>
      )}
    </RouteNavigator>
  );
}

// ═══════════════ Bileşen ═══════════════

export function RouteBuilderClient({
  sites,
  lang,
  citySlug,
  center,
  zoom,
  approximate,
  cityMarkers,
  cityModels = [],
  /** Opsiyonel navigasyon callback — verilmezse router.push ile varsayılan şehir sayfasına gider. */
  onClose,
}: {
  readonly onClose?: () => void;
  sites: readonly RouteBuilderSite[];
  lang: LanguageCode;
  citySlug: string;
  center: LatLng;
  zoom: number;
  /** true → local provider (yaklaşık rota); canlı navigasyon kapalı. */
  approximate: boolean;
  /** Published-only şehir markerları (getCityMapData — ev sahibi parite). */
  cityMarkers: readonly MapMarkerData[];
  /** Published-only 3D modeller. */
  cityModels?: readonly MapModelPlacement[];
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [transport, setTransport] = useState<TransportOption>('walking');
  const [session, setSession] = useState<NavigatorSession | null>(null);
  const [locating, setLocating] = useState(false);

  const labels =
    lang === 'en'
      ? {
          title: 'Create your route',
          empty: 'No published sites to select in this city yet.',
          sitesLegend: 'Select stops',
          selected: (n: number) => `${n} stops selected`,
          minSelection: 'Select at least 2 stops to start navigation.',
          transport: 'Transport',
          gpsHint:
            'When you create the route, your location is requested once; if permission is denied, the route starts from the first stop.',
          locating: 'Getting your location…',
          privacyNote:
            'Stop coordinates and — if you grant permission — your start location are sent to Mapbox for route calculation; your location is never stored.',
          approximateNote:
            'Route is calculated locally as an approximate (as-the-crow-flies) line; coordinates are not sent to any third party.',
          navigate: 'Create route',
          clear: 'Clear',
        }
      : {
          title: 'Kendi rotanı oluştur',
          empty: 'Bu şehirde henüz seçilebilir yayınlanmış eser yok.',
          sitesLegend: 'Durakları seç',
          selected: (n: number) => `${n} durak seçildi`,
          minSelection: 'Navigasyonu başlatmak için en az 2 durak seçin.',
          transport: 'Ulaşım',
          gpsHint:
            'Rotayı oluşturduğunuzda konumunuz bir kez istenir; izin vermezseniz rota ilk duraktan başlar.',
          locating: 'Konum alınıyor…',
          privacyNote:
            'Rotayı oluşturduğunuzda durak koordinatları ve izin verirseniz başlangıç konumunuz Mapbox\u2019a iletilir; konumunuz saklanmaz.',
          approximateNote:
            'Rota yerelde yaklaşık (kuş uçuşu) olarak hesaplanır; koordinatlar üçüncü tarafa iletilmez.',
          navigate: 'Rotayı Oluştur',
          clear: 'Temizle',
        };

  /** Gönderilebilir duraklar: seçili + geçerli koordinatlı (fail-closed). */
  const validStops = useMemo(
    () =>
      sites.filter(
        (site) => selected.has(site.slug) && sitePosition(site) !== null,
      ),
    [sites, selected],
  );

  const canNavigate = validStops.length >= MIN_STOPS && !locating;

  function toggle(slug: string): void {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) {
        next.delete(slug);
      } else if (next.size < MAX_STOPS) {
        // §8.3 üst sınırı: 25'ten fazlası seçilemez (server yine de otorite).
        next.add(slug);
      }
      return next;
    });
  }

  /**
   * "Rotayı Oluştur": tek atımlık GPS (provider arkasında, ~8sn üst sınır)
   * → konum VARSA session.start; hata/red/timeout → start YOK +
   * locationFallback bilgilendirmesi. Rota her durumda oluşturulur.
   */
  async function handleNavigate(): Promise<void> {
    if (!canNavigate || session !== null) return;
    setLocating(true);
    const resolution = await resolveStart();
    setLocating(false);
    // Anlık görüntü: navigasyon sırasında seçim değişmez (seçim sheet'i
    // gizlidir); çıkışta seçim yerinde kalır. start yalnız React state'te
    // (storage/URL YASAK — §16.2).
    setSession({
      stops: toNavigatorStops(sites, selected),
      transportMode: transport,
      ...(resolution.kind === 'located' ? { start: resolution.start } : {}),
      locationFallback: resolution.kind === 'fallback',
    });
  }

  function handleClear(): void {
    setSelected(new Set());
    setSession(null);
  }

  // ─── Oturum aktif: tek harita + RouteNavigator paneli (map-3d-pwa) ───
  if (session !== null) {
    return (
      <RouteBuilderSessionView
        citySlug={citySlug}
        lang={lang}
        center={center}
        zoom={zoom}
        approximate={approximate}
        cityMarkers={cityMarkers}
        cityModels={cityModels}
        session={session}
        onExit={() => setSession(null)}
      />
    );
  }

  // ─── Seçim aşaması: full-viewport harita + üstünde seçim sheet'i ───
  return (
    <section
      aria-label={labels.title}
      className="route-builder-flow"
      data-route-builder={citySlug}
    >
      <div className="route-builder-flow__map">
        <MapView
          citySlug={citySlug}
          center={center}
          zoom={zoom}
          lang={lang}
          markers={cityMarkers}
          models={cityModels}
          label={lang === 'en' ? 'City map' : 'Şehir haritası'}
        />
      </div>

      <div className="route-builder-sheet">
        <div className="route-builder-sheet__header">
          <h2 className="route-builder-sheet__title">{labels.title}</h2>
          <button
            type="button"
            className="route-builder-sheet__close"
            aria-label={lang === 'en' ? 'Close route builder' : 'Rota oluşturucuyu kapat'}
            onClick={() => {
              if (onClose) {
                onClose();
              } else {
                router.push(`/${citySlug}`);
              }
            }}
          >
            ✕
          </button>
        </div>
        <div className="route-builder-sheet__body">
          <div className="route-builder route-builder--sheet">
            {sites.length === 0 ? (
              <p>{labels.empty}</p>
            ) : (
              <>
                <fieldset>
                  <legend>{labels.transport}</legend>
                  {TRANSPORT_OPTIONS.map((option) => (
                    <label key={option.value}>
                      <input
                        type="radio"
                        name="transport"
                        value={option.value}
                        checked={transport === option.value}
                        onChange={() => setTransport(option.value)}
                      />
                      {lang === 'en' ? option.labelEn : option.labelTr}
                    </label>
                  ))}
                </fieldset>

                <p className="route-builder__privacy">
                  {approximate ? labels.approximateNote : labels.privacyNote}
                </p>
                <p className="route-builder__start">{labels.gpsHint}</p>

                <fieldset>
                  <legend>{labels.sitesLegend}</legend>
                  <ul>
                    {sites.map((site) => (
                      <li key={site.slug}>
                        <label>
                          <input
                            type="checkbox"
                            checked={selected.has(site.slug)}
                            disabled={
                              !selected.has(site.slug) &&
                              selected.size >= MAX_STOPS
                            }
                            onChange={() => toggle(site.slug)}
                          />
                          {site.name}
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>

                <p aria-live="polite">
                  {locating ? labels.locating : labels.selected(selected.size)}
                </p>
                {validStops.length < MIN_STOPS ? (
                  <p className="route-builder__hint">{labels.minSelection}</p>
                ) : null}

                <div className="route-builder__actions">
                  <button
                    type="button"
                    disabled={!canNavigate}
                    onClick={() => {
                      void handleNavigate();
                    }}
                  >
                    {labels.navigate}
                  </button>
                  <button type="button" onClick={handleClear}>
                    {labels.clear}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
