'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { MapView } from '@/components/map/MapView';
import {
  RouteNavigator,
  type RouteNavigatorMapProps,
} from '@/components/route-navigator/RouteNavigator';
import type { NavigatorStop } from '@/components/route-navigator/navigator-core';
import type {
  LanguageCode,
  LatLng,
  MapMarkerData,
  MapModelPlacement,
  TransportMode,
} from '@/lib/providers/types';
import { RouteBuilderSelectionSheet } from './RouteBuilderSelectionSheet';
import { EMPTY_EXTRAS, type MapExtrasStore } from '@/lib/map/extras-store';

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
  /** Rating stats for display in the selection sheet. Always populated by route builder page. */
  ratingAverage?: number | null;
  ratingCount?: number;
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

// ═══════════════ Geçici kullanıcı rotası (bellek-içi, §16.2) ═══════════════

/** Geçici rota adı üst sınırı (UX sınırı; doğruluk otoritesi normalize fn). */
export const USER_ROUTE_NAME_MAX_LENGTH = 60;

/** Kaydedilecek geçici rota taslağı — host'un bellek-içi state'ine gider. */
export interface UserRouteDraft {
  readonly name: string;
  readonly stops: readonly NavigatorStop[];
  readonly transportMode: TransportOption;
}

/**
 * Geçici rota adını doğrular (test edilebilir saf yardımcı): trim + boş
 * olmayan + ≤60 karakter; aksi halde null (fail-closed). Ad YALNIZ metin
 * olarak render edilir (React escape — HTML enjeksiyon yüzeyi yok).
 */
export function normalizeUserRouteName(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > USER_ROUTE_NAME_MAX_LENGTH) {
    return null;
  }
  return trimmed;
}

export interface RouteBuilderEmbeddedOptions {
  /** Shared external store — navigator lift çıktısı bu store'a yazılır. */
  readonly store: MapExtrasStore;
  /** Host kapatma (embedded modda router.push YERİNE kullanılır). */
  readonly onClose: () => void;
  /**
   * Geçici rota kaydetme (opsiyonel): ad + duraklar + ulaşım modu host'un
   * BELLEK-İÇİ React state'ine iletilir (§16.2 — localStorage/
   * sessionStorage/URL/DB/analytics YASAK; sayfa yenilenince silinir).
   * Kaydetme GPS GEREKTİRMEZ (konum istenmez).
   */
  readonly onSaveRoute?: (draft: UserRouteDraft) => void;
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

/** Seçim aşaması: host haritasına EMPTY_EXTRAS iletir (modül kapsamı — render içi remount YOK). */
function FlushEmptyExtras({ store }: { store: MapExtrasStore }) {
  useEffect(() => {
    store.setState(EMPTY_EXTRAS);
    return () => {
      store.setState(EMPTY_EXTRAS);
    };
  }, [store]);
  return null;
}

/** Render sırasında senkron external store güncellemesini önlemek için effect köprüsü. */
function SyncEmbeddedMapExtras({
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

export function RouteBuilderClient({
  sites,
  lang,
  citySlug,
  center,
  zoom,
  approximate,
  cityMarkers,
  cityModels = [],
  embedded,
}: {
  readonly embedded?: RouteBuilderEmbeddedOptions;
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
  // Client-side rating fetch (server component'dan bağımsız)
  const [ratingMap, setRatingMap] = useState<Map<string, { average: number | null; count: number }>>(new Map());

  useEffect(() => {
    if (sites.length === 0) return;
    const slugs = sites.map((s) => s.slug).join(',');
    fetch(`/api/ratings/batch?citySlug=${encodeURIComponent(citySlug)}&slugs=${encodeURIComponent(slugs)}`)
      .then((r) => r.json())
      .then((data: { ratings: Record<string, { average: number | null; count: number }> }) => {
        const m = new Map<string, { average: number | null; count: number }>();
        for (const [slug, rating] of Object.entries(data.ratings)) {
          m.set(slug, rating);
        }
        setRatingMap(m);
      })
      .catch(() => {
        // Sessiz hata — yıldız gösterilmezse sorun yok
      });
  }, [sites, citySlug]);

  /** Seçim listesinde yıldız gösterimi için enriched sites */
  const sitesWithRatings = useMemo(
    () =>
      sites.map((site) => {
        const rating = ratingMap.get(site.slug);
        return {
          ...site,
          ratingAverage: rating ? rating.average : (site.ratingAverage ?? null),
          ratingCount: rating ? rating.count : (site.ratingCount ?? 0),
        };
      }),
    [sites, ratingMap],
  );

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

  const commonSheetProps = {
    lang,
    sites: sitesWithRatings,
    selected,
    transport,
    locating,
    approximate,
    canNavigate,
    validStopsCount: validStops.length,
    minStops: MIN_STOPS,
    maxStops: MAX_STOPS,
    onToggle: toggle,
    onTransportChange: (mode: TransportMode) => {
      setTransport(mode as TransportOption);
    },
    onNavigate: handleNavigate,
    onClear: handleClear,
    onClose: embedded?.onClose ?? (() => { router.push(`/${citySlug}`); }),
  };

  // ─── Oturum aktif: tek harita + RouteNavigator paneli (map-3d-pwa) ───
  if (session !== null) {
    // Embedded overlay: navigator lift → host map (KENDİ MapView'i YOK)
    if (embedded) {
      return (
        <div className="route-builder-overlay">
          <RouteNavigator
            citySlug={citySlug}
            lang={lang}
            stops={session.stops}
            {...(session.start !== undefined ? { start: session.start } : {})}
            transportMode={session.transportMode}
            approximate={approximate}
            locationFallback={session.locationFallback}
            onExit={() => {
              setSession(null);
              embedded.store.setState(EMPTY_EXTRAS);
            }}
            {...(embedded.onSaveRoute
              ? {
                  onSaveRoute: (name: string) => {
                    const save = embedded.onSaveRoute!;
                    const valid = toNavigatorStops(sites, selected);
                    if (valid.length >= MIN_STOPS && name.trim().length > 0) {
                      save({ name: name.trim(), stops: valid, transportMode: transport });
                    }
                  },
                }
              : {})}
          >
            {(mapProps) => (
              <SyncEmbeddedMapExtras store={embedded.store} mapProps={mapProps} />
            )}
          </RouteNavigator>
        </div>
      );
    }
    // Standalone: var olan RouteBuilderSessionView (MapView'li)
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

  // Embedded overlay: backdrop + sheet (MapView YOK; EMPTY_EXTRAS host'a iletilir).
  // Backdrop YALNIZCA seçim aşamasında render edilir: rota önizleme/tur
  // anında blur KALKMIŞ olur (oturum branch'inde backdrop YOK).
  if (embedded) {
    return (
      <div className="route-builder-overlay">
        <div
          className="route-builder-backdrop"
          onClick={embedded.onClose}
          aria-hidden="true"
        />
        <FlushEmptyExtras store={embedded.store} />
        <RouteBuilderSelectionSheet {...commonSheetProps} ariaModal />
      </div>
    );
  }

  // Standalone: full-viewport harita + üstünde seçim sheet'i
  return (
    <section
      aria-label={
        lang === 'en' ? 'Create your route' : 'Kendi rotanı oluştur'
      }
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
      <RouteBuilderSelectionSheet {...commonSheetProps} />
    </section>
  );
}
