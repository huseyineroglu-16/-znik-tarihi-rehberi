/**
 * İznik 3D Rehber — Kanonik Provider Sözleşmeleri (spec §15.2)
 *
 * Sahip: project-architecture (AGENTS.md §4). Bu dosya tek kanonik kontrattır;
 * kopyalanması/fork'lanması YASAK. Yalnızca tip tanımları içerir — runtime kod YOK.
 *
 * Kurallar (spec §15.4):
 *  - Domain/UI kodu yalnızca bu interfacelere bağımlıdır; provider'a özgü
 *    (mapbox-gl, Capacitor) tip sızması YASAK.
 *  - Doğrudan browser API kullanımı YASAK; her şey provider arkasında.
 *  - Adapter implementasyonları: map-3d-pwa (map/routing/audio/storage),
 *    public-web (analytics/share) sahipliğinde, composition root seçer.
 */

// ═══════════════ Ortak tipler ═══════════════

/** i18n whitelist — ADR-0005 (spec §7.3 supportedLangs whitelist) */
export type LanguageCode = 'tr' | 'en';

/** Server-side DB/whitelist doğrulamasından geçen şehir slug'ı */
export type CitySlug = string;

/** Scheme kısıtlı URL — javascript:, data:, file: tip düzeyinde dışlanır (spec §9.5) */
export type HttpUrl = `${'http' | 'https'}://${string}`;

export type LatLng = { readonly lat: number; readonly lng: number };

export type BBox = {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
};

/** spec §7.10 transport whitelist */
export type TransportMode = 'walking' | 'car' | 'bike';

export type Unsubscribe = () => void;

// ═══════════════ 1. MapProvider (spec §11.1–11.2) ═══════════════

export type MapStyleId = 'standard' | 'satellite' | 'historical' | 'night';

export interface MapInitOptions {
  readonly center: LatLng;
  readonly zoom: number;
  readonly minZoom?: number;
  readonly maxZoom?: number;
  readonly maxBounds?: BBox;
  /**
   * Başlangıç eğim açısı (derece, 0–85). Adapter 0–85 aralığına clamp eder.
   * MİNİMAL UI EXTENSION (map-3d-pwa görevi, 2026-08): kontrat sahibi
   * project-architecture'dır; bu alan yalnızca görsel başlangıç durumudur,
   * provider'a özgü davranış taşımaz (MapLibre `pitch` ile birebir eşlenir).
   */
  readonly pitch?: number;
  readonly styleId: MapStyleId;
  readonly lang: LanguageCode;
}

/** Marker metadata'sına script injection yapılamaz (spec §11.2) — yalnızca primitif değerler */
export type MapMarkerMetadata = Readonly<Record<string, string | number | boolean | null>>;

/** Public marker görseli — dış URL/HTML kabul edilmez (spec §11.2). */
export type MarkerIconId =
  | 'site'
  | 'cafe'
  | 'restaurant'
  | 'photo_point'
  | 'mosque'
  | 'museum'
  | 'tomb'
  | 'monument'
  | 'ruins'
  | 'church'
  | 'hamam'
  | 'bridge'
  | 'tower'
  | 'fountain'
  | 'library'
  | 'madrasa'
  | 'bazaar'
  | 'castle'
  ;

export interface MapMarkerData {
  readonly id: string;
  readonly position: LatLng;
  readonly title: string;
  readonly kind: 'site' | 'place' | 'photo_point';
  readonly icon?: MarkerIconId;
  readonly iconUrl?: string;       // CDN URL for custom uploaded icon image
  readonly iconChecksum?: string;  // SHA-256 of custom icon for integrity
  readonly metadata: MapMarkerMetadata;
}

/** Yalnızca published modeller buraya gelir (spec §11.2); URL CDN allowlist'ten */
export interface MapModelPlacement {
  readonly id: string;
  readonly position: LatLng;
  readonly glbUrl: HttpUrl;
  /** SHA-256 of the main GLB; required before a model can be rendered. */
  readonly fileChecksum: string;
  readonly lowGlbUrl?: HttpUrl;
  /** Integrity metadata for each secondary public asset. */
  readonly lowModelFileChecksum?: string;
  readonly posterUrl?: HttpUrl;
  readonly posterFileChecksum?: string | null;
  readonly rotation: { readonly x: number; readonly y: number; readonly z: number };
  readonly scale: number;
  readonly altitudeOffset: number;
  readonly minZoom: number;
  readonly maxZoom: number;
  /**
   * MİNİMAL UI EXTENSION (map-3d-pwa, 2026-08): model paneli görüntü adı.
   * Yalnızca UI etiketidir (textContent ile render edilir); adapter güvenlik
   * mantığında KULLANILMAZ. Server published name çevirisinden doldurur.
   */
  readonly title?: string;
  /**
   * MİNİMAL UI EXTENSION (map-3d-pwa, 2026-08): panelde tür rengi rozeti
   * için serbest biçim kategori dizesi (CSS sınıfı hash ile türetilir;
   * değer doğrudan class'a YAZILMAZ).
   */
  readonly category?: string;
}

export interface MapClickDetail {
  readonly position: LatLng;
  readonly markerId?: string;
}

/**
 * Rota çizgisi stil rolü — provider-agnostic; adapter sabit paletle eşler
 * (MapLibre: line-color/line-width paint property; değer kontrattan sızdırılmaz).
 */
export type RouteLineRole = 'active' | 'traveled';

/**
 * Rota çizgisi (polyline) verisi. Yalnızca görsel geometri taşır;
 * secret/token/URL içermez. MapLibre GeoJSON LineString kaynağına birebir
 * eşlenebilir (koordinat sırası [lng,lat] adapter sorumluluğunda).
 */
export interface RouteLineData {
  /** ^[A-Za-z0-9_-]{1,64}$ (adapter doğrular; layer/source id injection yüzeyi kapatılır) */
  readonly id: string;
  /** ≥2 nokta; adapter sınır doğrular (üst sınır adapter politikası) */
  readonly points: readonly LatLng[];
  /** default 'active' */
  readonly role?: RouteLineRole;
}

export interface MapHandle {
  flyTo(center: LatLng, zoom: number, pitch?: number): void;
  fitBounds(bbox: BBox, paddingPx?: number): void;
  addMarker(marker: MapMarkerData): void;
  removeMarker(markerId: string): void;
  /** Model sandboxed context'te, yalnızca CDN/storage alanından yüklenir (spec §10.5) */
  addModel(model: MapModelPlacement): Promise<void>;
  removeModel(modelId: string): void;
  onMapClick(handler: (detail: MapClickDetail) => void): Unsubscribe;
  onMarkerClick(handler: (marker: MapMarkerData) => void): Unsubscribe;
  /**
   * MİNİMAL UI EXTENSION (map-3d-pwa, 2026-08): 3D model rozet tıklaması.
   * Handler'a yalnızca adapter'a önceden verilmiş MapModelPlacement iletilir
   * (yeni veri kaynağı YOK); MapLibre adapter'ı aynı sözleşmeyi uygular.
   */
  onModelClick(handler: (model: MapModelPlacement) => void): Unsubscribe;
  /**
   * MİNİMAL UI EXTENSION (map-3d-pwa, 2026-08): Harita kullanıcı tarafından
   * sürüklendiğinde/kaydırıldığında/döndürüldüğünde tetiklenen kullanıcı etkileşimi dinleyicisi.
   */
  onUserInteraction?(handler: () => void): Unsubscribe;
  /**
   * Rota çizgisi ekle/güncelle (id ile idempotent). Adapter RouteLineData'yı
   * doğrular (id pattern, ≥2 nokta) ve MapLibre eşlenebilir polyline olarak
   * render eder; veriye dayalı stil/HTML içermez.
   */
  addRouteLine(line: RouteLineData): void;
  /** Verilen id'li rota çizgisini kaldırır (yoksa no-op). */
  removeRouteLine(id: string): void;
  /**
   * Canlı kullanıcı konumu; null → temizle. Marker'lardan ayrı, tekil.
   * accuracyMeters yalnız görsel gösterge içindir; secret içermez.
   *
   * MİNİMAL UI EXTENSION (map-3d-pwa, 2026-08 — canlı navigasyon):
   * `headingDeg` (0-360) yalnızca görsel yön göstergesidir; adapter değeri
   * SABIT CSS sınıf paletine kuantalar (8 yön) — inline style YASAK
   * (CSP §9.4). MapLibre adapter'ı aynı sözleşmeyi uygular.
   */
  setUserLocation(
    position: LatLng | null,
    options?: {
      readonly accuracyMeters?: number;
      readonly headingDeg?: number;
    },
  ): void;
  destroy(): void;

  /**
   * Harita stilini çalışma zamanında değiştirir (haritayı yeniden kurmaz).
   * Adapter, mapbox-gl `map.setStyle(url)` (varsayılan diff:true) ile uygular —
   * Mapbox sadece değişen tile/layer'ları günceller, mevcut marker/layer/source
   * korunur.
   *
   * GÜVENLİK (spec §11.1, §9.4):
   *  - Stil URL'si yalnızca SABİT STYLE_URLS kaydından lookup edilir;
   *    dış girdi/styleId dışı parametre ALMAZ.
   *  - Rastgele URL/style string'i kabul EDİLMEZ (fail-closed).
   *  - CSP `api.mapbox.com` connect-src'i tüm `mapbox://styles/…` stilleri
   *    için yeterlidir — ek CSP izni GEREKMEZ.
   *
   * MapLibre portability: Maplibre `map.setStyle(url)` ile birebir eşlenir.
   */
  setStyle(styleId: MapStyleId): void;
}

/** İlk implementasyon: Mapbox adapter; MapLibre adapter'ı aynı kontratı uygular (spec §3.2) */
export interface MapProvider {
  readonly providerId: string; // 'mapbox' | 'maplibre'
  createMap(container: HTMLElement, options: MapInitOptions): Promise<MapHandle>;
}

// ═══════════════ 2. RoutingProvider ═══════════════

export interface RouteStopInput {
  readonly id: string;
  readonly position: LatLng;
}

export interface RouteLeg {
  readonly distanceMeters: number;
  readonly durationMin: number;
  readonly geometry?: readonly LatLng[];
}

export interface OptimizedRoute {
  readonly orderedStopIds: readonly string[];
  readonly legs: readonly RouteLeg[];
  readonly totalDistanceMeters: number;
  readonly totalDurationMin: number;
}

export interface RoutingProvider {
  optimizeStops(input: {
    readonly stops: readonly RouteStopInput[];
    readonly start?: LatLng;
    readonly end?: LatLng;
    readonly transportMode: TransportMode;
  }): Promise<OptimizedRoute>;
}

// ═══════════════ 3. SearchProvider ═══════════════

export type SearchResultType = 'site' | 'place' | 'route' | 'photo_point';

export interface SearchResultItem {
  readonly type: SearchResultType;
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly snippet?: string;
  readonly position?: LatLng;
}

export interface SearchResponse {
  readonly items: readonly SearchResultItem[];
  readonly total: number;
}

export interface SearchProvider {
  /** query length limit + injection koruması server-side (spec §8.3) */
  search(input: {
    readonly query: string;
    readonly citySlug: CitySlug;
    readonly lang: LanguageCode;
    readonly limit: number;
  }): Promise<SearchResponse>;
}

// ═══════════════ 4. GeolocationProvider (yalnızca foreground — spec §15.4) ═══════════════

export interface GeolocationOptions {
  readonly timeoutMs?: number;
  readonly maximumAgeMs?: number;
  readonly highAccuracy?: boolean;
}

export interface GeolocationRead {
  readonly position: LatLng;
  readonly accuracyMeters: number;
  readonly timestampMs: number;
  /**
   * 0-360 | NaN/null → undefined (adapter normalize eder); yalnızca görsel
   * yön göstergesi için. Konum hassasiyeti/secret içermez.
   */
  readonly headingDeg?: number;
  /** m/s; reroute hysteresis kararı çağıranındır, adapter tüketmez */
  readonly speedMps?: number;
}

export type GeolocationErrorCode =
  | 'permission_denied'
  | 'position_unavailable'
  | 'timeout'
  | 'unsupported';

export type GeolocationUpdate =
  | { readonly ok: true; readonly data: GeolocationRead }
  | { readonly ok: false; readonly code: GeolocationErrorCode };

export interface GeolocationProvider {
  isSupported(): boolean;
  /** Reddedildiğinde GeolocationErrorCode ile reject olur */
  getCurrent(options?: GeolocationOptions): Promise<GeolocationRead>;
  watch(
    onUpdate: (update: GeolocationUpdate) => void,
    options?: GeolocationOptions,
  ): Unsubscribe;
}

// ═══════════════ 5. StorageProvider (spec §14.3–14.4) ═══════════════

export interface OfflinePackageManifest {
  readonly citySlug: CitySlug;
  readonly packageId: string;
  readonly version: string;
  readonly url: HttpUrl;
  readonly checksumSha256: string;
  readonly totalBytes: number;
}

export type OfflinePackageActivationResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: 'checksum_mismatch' | 'quota_exceeded' | 'network_error';
    };

export interface StorageProvider {
  /** Dönen değer ÇAĞIRAN tarafından validate edilir (spec §14.4); secret saklanmaz */
  getJson(key: string): Promise<unknown>;
  setJson(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  /** Kullanıcı verisi silme imkânı (spec §14.4) */
  clearUserData(): Promise<void>;
  /** Aktivasyon öncesi checksum doğrulaması ZORUNLU (spec §14.3) */
  downloadAndActivateOfflinePackage(
    manifest: OfflinePackageManifest,
  ): Promise<OfflinePackageActivationResult>;
  removeOfflinePackage(citySlug: CitySlug): Promise<void>;
}

// ═══════════════ 6. AudioProvider (spec §10.6) ═══════════════

export type AudioPlaybackState =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'stopped'
  | 'error';

export interface AudioTrackRef {
  readonly id: string;
  readonly url: HttpUrl; // public CDN
  readonly lang: LanguageCode;
  readonly durationSec?: number;
}

export interface AudioHandle {
  play(): Promise<void>;
  pause(): void;
  stop(): void;
  seekTo(seconds: number): void;
  /** 0..1 aralığına clamp edilir */
  setVolume(volume: number): void;
  getState(): AudioPlaybackState;
  onStateChange(handler: (state: AudioPlaybackState) => void): Unsubscribe;
  destroy(): void;
}

export interface AudioProvider {
  /** Streaming oynatma; metadata sanitize provider sorumluluğunda (spec §10.6) */
  load(track: AudioTrackRef): Promise<AudioHandle>;
}

// ═══════════════ 7. ShareProvider ═══════════════

export interface ShareRequest {
  readonly title: string;
  readonly text: string;
  /** Yalnızca internal canonical URL (spec §9.6 open redirect koruması) */
  readonly url: HttpUrl;
}

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'unsupported';

export interface ShareProvider {
  isSupported(): boolean;
  share(request: ShareRequest): Promise<ShareOutcome>;
}

// ═══════════════ 8. NotificationProvider ═══════════════
// v1: push YASAK (spec §2.2); yalnızca yerel bildirim / no-op fallback.

export type NotificationPermissionState = 'granted' | 'denied' | 'undetermined';

export interface LocalNotificationRequest {
  readonly title: string;
  readonly body: string;
  readonly tag?: string;
}

export interface NotificationProvider {
  isSupported(): boolean;
  getPermissionState(): Promise<NotificationPermissionState>;
  /** Just-in-time izin (spec §15.4); reddedilirse güvenli fallback */
  requestPermission(): Promise<NotificationPermissionState>;
  showLocal(request: LocalNotificationRequest): Promise<void>;
}

// ═══════════════ 9. AnalyticsProvider (spec §16.4, §12.11) ═══════════════

export type AnalyticsPayloadValue = string | number | boolean | null;

export interface AnalyticsEvent {
  /**
   * Rezerve sponsor eventleri (spec §12.11): sponsor_viewed, sponsor_clicked,
   * sponsor_call_clicked, sponsor_route_added, sponsor_place_opened.
   * Payload'da PII (e-posta, telefon, kullanıcı adı, kalıcı hassas konum) YASAK.
   */
  readonly name: string;
  readonly citySlug?: CitySlug;
  readonly lang?: LanguageCode;
  readonly payload?: Readonly<Record<string, AnalyticsPayloadValue>>;
}

export interface AnalyticsProvider {
  /** Event şeması server-side validate edilir (POST /api/analytics/event) */
  track(event: AnalyticsEvent): void;
  flush(): Promise<void>;
}

// ═══════════════ 10. PlatformAdapter (spec §15.3–15.4) ═══════════════

export type PlatformId = 'web' | 'ios' | 'android';

export interface PlatformCapabilities {
  readonly geolocation: boolean;
  readonly notifications: boolean;
  readonly share: boolean;
  readonly secureStorage: boolean;
  readonly haptics: boolean;
  readonly offlinePackages: boolean;
}

/** Token gibi hassas veri için; localStorage YASAK (spec §14.4, §15.4) */
export interface SecureKeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface PlatformAdapter {
  readonly platform: PlatformId;
  /** Feature detection olmadan native plugin çağrılmaz (spec §15.3) */
  getCapabilities(): PlatformCapabilities;
  /** Web'de null dönebilir → güvenli fallback */
  getSecureStorage(): SecureKeyValueStore | null;
  /** Scheme zaten HttpUrl ile kısıtlı; rel=noopener implementasyon sorumluluğu */
  openExternalUrl(url: HttpUrl): void;
  /** Deep link path'i internal allowlist ile validate edilir (spec §15.4) */
  onDeepLink(handler: (internalPath: string) => void): Unsubscribe;
}

// ═══════════════ Composition ═══════════════

export interface ProviderRegistry {
  readonly map: MapProvider;
  readonly routing: RoutingProvider;
  readonly search: SearchProvider;
  readonly geolocation: GeolocationProvider;
  readonly storage: StorageProvider;
  readonly audio: AudioProvider;
  readonly share: ShareProvider;
  readonly notification: NotificationProvider;
  readonly analytics: AnalyticsProvider;
  readonly platform: PlatformAdapter;
}

/** Web vs Capacitor provider setini seçen composition root — map-3d-pwa sahipliği */
export type ProviderRegistryFactory = () => ProviderRegistry;
