/**
 * RouteNavigator davranış çekirdeği — React'ten BAĞIMSIZ kontrolör
 * (spec §8.3 canlı navigasyon; map-3d-pwa sahipliği).
 *
 * Tasarım (offroute.ts ile aynı felsefe — saf çekirdek + ince UI):
 *  - Tüm karar mantığı burada; RouteNavigator.tsx yalnızca sunum.
 *    Böylece davranış web ve (ileride) Capacitor provider'ında aynı
 *    kalır (AGENTS.md §4) ve DOM olmadan test edilebilir.
 *  - Zaman kaynağı TEKTİR: konum okumalarının `timestampMs`'i
 *    (evaluateOffRoute ile aynı saat domain'i — cooldown/trigger
 *    tutarlılığı). `setTimeout` yalnız throttle trailing-edge için.
 *  - Sapma/reroute kuralları kanonik çekirdekten gelir (offroute.ts):
 *    3 ardışık breach VEYA ilk breach'ten ≥10sn → off-route;
 *    reroute sonrası 15sn cooldown; gereksiz reroute YOK.
 *  - Sonsuz loading imkânsız: optimize çağrıları (başlangıç + reroute)
 *    OPTIMIZE_TIMEOUT_MS istemci üst sınırıyla sınırlandırılır; ayrıca
 *    destroy sonrası yeniden mount (React StrictMode dev davranışı)
 *    yeni yaşam döngüsü olarak desteklenir (eski "kalıcı zehirleme"
 *    hatası "Rota hesaplanıyor…" sonsuz loading üretiyordu).
 *  - Gizlilik (§16.2): konum yalnız anlık optimize isteğinde `start`
 *    olarak kullanılır; saklanmaz, analytics'e yazılmaz. approximate
 *    (local provider) modunda canlı navigasyon KAPALIdır — yalnız konum
 *    markerı gösterilir, off-route değerlendirmesi YAPILMAZ.
 */

import {
  evaluateOffRoute,
  INITIAL_OFF_ROUTE_STATE,
  type OffRouteState,
} from '@/lib/routing/offroute';
import type {
  BBox,
  GeolocationOptions,
  GeolocationRead,
  GeolocationUpdate,
  LatLng,
  TransportMode,
  Unsubscribe,
} from '@/lib/providers/types';

/** Navigasyon durağı — published server verisinden (koordinatlar public içerik). */
export interface NavigatorStop {
  readonly id: string;
  readonly name: string;
  readonly lat: number;
  readonly lng: number;
}

/**
 * POST /api/routes/optimize istek gövdesi (server otorite — §8.5).
 * `start` OPSİYONELDİR: verilmezse server ilk sıralı durak semantiğiyle
 * (start = stops[0]) çalışır (optimizeStopOrder: input.start ?? stops[0]).
 */
export interface OptimizeRequestBody {
  readonly stops: readonly {
    readonly id: string;
    readonly lat: number;
    readonly lng: number;
  }[];
  readonly start?: LatLng;
  readonly transportMode: TransportMode;
}

/** Şekil-doğrulanmış optimize yanıtı (client yanıtı da güvenilmez — §8.2). */
export interface ParsedOptimizeResponse {
  readonly orderedStopIds: readonly string[];
  readonly legs: readonly {
    readonly distanceMeters: number;
    readonly durationMin: number;
    readonly geometry: readonly LatLng[];
  }[];
  readonly totalDistanceMeters: number;
  readonly totalDurationMin: number;
  readonly approximate: boolean;
}

/** Fetch/ağ hatası (offline) — HTTP hata zarfından AYIRT edilir. */
export class OptimizeTransportError extends Error {
  constructor() {
    super('optimize: network transport failed');
    this.name = 'OptimizeTransportError';
  }
}

/** HTTP hata zarfı ({ error: { code, message } } — §8.2 güvenli mesaj). */
export class OptimizeServiceError extends Error {
  /** Server'ın güvenli generic mesajı; null → istemci fallback metni. */
  readonly safeMessage: string | null;
  constructor(safeMessage: string | null) {
    super('optimize: service error');
    this.name = 'OptimizeServiceError';
    this.safeMessage = safeMessage;
  }
}

/** Beklenmeyen/bozuk yanıt şeması — fail-closed. */
export class OptimizeInvalidResponseError extends Error {
  constructor() {
    super('optimize: invalid response shape');
    this.name = 'OptimizeInvalidResponseError';
  }
}

/**
 * Optimize isteği istemci tarafı üst sınırını aştı (asılı fetch/server).
 * Sonsuz loading'i imkânsız kılar: server bütçesi (8sn timeout + 1 retry,
 * en kötü 2 segment ≈ 32sn) aşılırsa istemci vazgeçer ve hata gösterir.
 */
export class OptimizeTimeoutError extends Error {
  constructor() {
    super('optimize: client-side timeout exceeded');
    this.name = 'OptimizeTimeoutError';
  }
}

// ═══════════════ Yanıt ayrıştırma (savunma katmanı) ═══════════════

const MAX_STOPS = 25;

function isValidLatLng(value: unknown): value is LatLng {
  if (value === null || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.lat === 'number' &&
    Number.isFinite(record.lat) &&
    record.lat >= -90 &&
    record.lat <= 90 &&
    typeof record.lng === 'number' &&
    Number.isFinite(record.lng) &&
    record.lng >= -180 &&
    record.lng <= 180
  );
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * Başarı yanıtı şekil doğrulaması. Beklenen kontrat (optimize.ts +
 * mapbox-directions.ts): legs sayısı = durak + 1 (start→1., ara duraklar,
 * son→end; end verilmediyse son durak — dejenere son leg).
 */
export function parseOptimizeResponse(raw: unknown): ParsedOptimizeResponse | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;

  const ids = record.orderedStopIds;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_STOPS) return null;
  if (
    !ids.every(
      (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id),
    )
  ) {
    return null;
  }

  const legs = record.legs;
  // start ve end opsiyonel: duraklar arası (ids.length - 1), +start/+end ile
  // en fazla ids.length + 1 bacak olabilir.
  const minLegs = Math.max(1, ids.length - 1);
  const maxLegs = ids.length + 1;
  if (!Array.isArray(legs) || legs.length < minLegs || legs.length > maxLegs) return null;
  const parsedLegs: {
    readonly distanceMeters: number;
    readonly durationMin: number;
    readonly geometry: readonly LatLng[];
  }[] = [];
  for (const leg of legs) {
    if (leg === null || typeof leg !== 'object' || Array.isArray(leg)) return null;
    const legRecord = leg as Record<string, unknown>;
    if (!isNonNegativeFinite(legRecord.distanceMeters)) return null;
    if (!isNonNegativeFinite(legRecord.durationMin)) return null;
    const geometry = legRecord.geometry;
    if (!Array.isArray(geometry) || geometry.length < 2) return null;
    if (!geometry.every((point) => isValidLatLng(point))) return null;
    parsedLegs.push({
      distanceMeters: legRecord.distanceMeters,
      durationMin: legRecord.durationMin,
      geometry: geometry as readonly LatLng[],
    });
  }

  if (!isNonNegativeFinite(record.totalDistanceMeters)) return null;
  if (!isNonNegativeFinite(record.totalDurationMin)) return null;
  if (typeof record.approximate !== 'boolean') return null;

  return {
    orderedStopIds: ids as readonly string[],
    legs: parsedLegs,
    totalDistanceMeters: record.totalDistanceMeters,
    totalDurationMin: record.totalDurationMin,
    approximate: record.approximate,
  };
}

/**
 * Kanonik hata zarfından { error: { message } } güvenli mesajını alır.
 * Server mesajları generic/güvenlidir (§8.2); bozuk zarf → null (çağıran
 * fallback metni kullanır).
 */
export function parseSafeErrorMessage(raw: unknown): string | null {
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    const error = (raw as Record<string, unknown>).error;
    if (error !== null && typeof error === 'object' && !Array.isArray(error)) {
      const message = (error as Record<string, unknown>).message;
      if (
        typeof message === 'string' &&
        message.trim().length > 0 &&
        message.length <= 500
      ) {
        return message;
      }
    }
  }
  return null;
}

// ═══════════════ Durum modeli ═══════════════

export type NavigatorStatus = 'loading' | 'ready' | 'error';

export type NavigatorError =
  | { readonly kind: 'routing'; readonly message: string | null }
  | { readonly kind: 'offline' };

export type GpsStatus = 'idle' | 'active' | 'denied' | 'unavailable' | 'unsupported';

export interface RoutePlanPublic {
  /** Optimize sırayla çözülmüş BİLİNEN duraklar (bilinmeyen id atlanır). */
  readonly orderedStops: readonly NavigatorStop[];
  readonly totalDistanceMeters: number;
  readonly totalDurationMin: number;
  readonly approximate: boolean;
  /** Aktif rota çizgisi noktaları (reroute sonrası değişir). */
  readonly routeLinePoints: readonly LatLng[];
}

export interface UserLocationPublic {
  readonly position: LatLng;
  readonly accuracyMeters: number;
  readonly headingDeg?: number;
}

export interface RouteNavigatorState {
  readonly status: NavigatorStatus;
  readonly error: NavigatorError | null;
  readonly plan: RoutePlanPublic | null;
  /** 'idle' → başlatılmamış; 'active' → canlı takip; 'stopped' → durduruldu. */
  readonly navigation: 'idle' | 'active' | 'stopped';
  readonly gps: GpsStatus;
  readonly userLocation: UserLocationPublic | null;
  /** Geçilen durak sayısı (orderedStops başından itibaren). */
  readonly passedCount: number;
  readonly remainingStops: readonly NavigatorStop[];
  readonly remainingDistanceMeters: number | null;
  readonly rerouting: boolean;
  readonly rerouteError: 'routing' | 'offline' | null;
}

export const INITIAL_NAVIGATOR_STATE: RouteNavigatorState = {
  status: 'loading',
  error: null,
  plan: null,
  navigation: 'idle',
  gps: 'idle',
  userLocation: null,
  passedCount: 0,
  remainingStops: [],
  remainingDistanceMeters: null,
  rerouting: false,
  rerouteError: null,
};

// ═══════════════ Saf görünüm yardımcıları ═══════════════

/**
 * Rota geometrisinin (+start VERİLDİYSE start'ın) kapsayan BBox'ı —
 * önizlemede haritanın TÜM ROTAYI göstermesi için (fitBounds).
 *
 * Saf ve fail-closed: WGS84 aralık/finite doğrulamasından geçmeyen
 * noktalar ATLANIR; 2'den az geçerli nokta varsa null (dejenere bbox'a
 * fitBounds uygulanmaz — kontrol çağıranındır).
 */
export function routeBounds(
  plan: RoutePlanPublic | null,
  start?: LatLng,
): BBox | null {
  let west = Number.POSITIVE_INFINITY;
  let south = Number.POSITIVE_INFINITY;
  let east = Number.NEGATIVE_INFINITY;
  let north = Number.NEGATIVE_INFINITY;
  let validCount = 0;
  const fold = (point: unknown): void => {
    if (!isValidLatLng(point)) return;
    const p = point as LatLng;
    west = Math.min(west, p.lng);
    south = Math.min(south, p.lat);
    east = Math.max(east, p.lng);
    north = Math.max(north, p.lat);
    validCount++;
  };
  if (start !== undefined) fold(start);
  if (plan !== null) {
    for (const point of plan.routeLinePoints) fold(point);
  }
  if (validCount < 2) return null;
  return { west, south, east, north };
}

// ═══════════════ Bağımlılık enjeksiyonu ═══════════════

export interface NavigatorDeps {
  /** POST /api/routes/optimize sarmalayıcısı (fetch + zarf ayrıştırma). */
  optimize(request: OptimizeRequestBody): Promise<ParsedOptimizeResponse>;
  /**
   * registry.geolocation.watch sarmalayıcısı (async: registry dinamik
   * import edilir; mapbox-gl chunk'ı bu bileşen için istenmeden yüklenmez).
   */
  watch(
    onUpdate: (update: GeolocationUpdate) => void,
    options?: GeolocationOptions,
  ): Promise<Unsubscribe>;
}

export interface NavigatorConfig {
  readonly stops: readonly NavigatorStop[];
  /**
   * OPSİYONEL başlangıç konumu (gerçek GPS — §16.2 anlık istek).
   * Verilmezse rota İLK SIRALI DURAKTAN başlar (server semantiği;
   * client bu akışı bloklamaz — GPS reddi rota oluşturmayı engellemez).
   */
  readonly start?: LatLng;
  readonly transportMode: TransportMode;
  /** true (local provider) → canlı navigasyon KAPALI, statik çizgi + marker. */
  readonly approximate: boolean;
}

/** Konum güncellemesi işleme alt sınırı (~1Hz; fazlası throttle edilir). */
export const MIN_LOCATION_INTERVAL_MS = 1000;

/**
 * Optimize çağrısının istemci tarafı üst sınırı (sonsuz loading imkânsız).
 * Server bütçesinden UZUN olmalı: mapbox-directions adapter'ı en kötü durumda
 * 2 ardışık segment × (8sn timeout + 8sn retry) ≈ 32sn çalışabilir; 45sn
 * buna güvenli pay bırakır (meşru yavaş yanıt yanlışlıkla öldürülmez).
 */
export const OPTIMIZE_TIMEOUT_MS = 45_000;

/**
 * §8.3 sunucu kuralının client aynası: optimize edilecek durak sayısı
 * en az 2 (server 2..25 zorlar — otorite server'dır; bu, ağ turu
 * olmadan fail-closed erken savunmadır).
 */
const MIN_NAVIGATOR_STOPS = 2;

// ═══════════════ İç plan (leg geometrisi haritalaması) ═══════════════

interface InternalPlan {
  readonly orderedIds: readonly string[];
  readonly legStartVertexIndex: readonly number[];
  readonly legDistances: readonly number[];
  readonly geometry: readonly LatLng[];
  readonly public: RoutePlanPublic;
}

interface PlanBuildInput {
  readonly response: ParsedOptimizeResponse;
  /** İsteğin start'ı (opsiyonel — yoksa undefined); yalnızca bağlam bilgisidir. */
  readonly requestStart: LatLng | undefined;
  readonly stopsById: ReadonlyMap<string, NavigatorStop>;
}

/**
 * Yanıttan iç plan kurar: leg geometrileri uç noktaları paylaşacak biçimde
 * TEK polyline'a birleştirilir; her leg'in başlangıç vertex index'i kaydedilir
 * (segmentIndex → hangi leg'deyiz → geçilen duraklar / kalan mesafe).
 */
function buildPlan(input: PlanBuildInput): InternalPlan {
  const { response, requestStart, stopsById } = input;
  const orderedStops: NavigatorStop[] = [];
  for (const id of response.orderedStopIds) {
    const stop = stopsById.get(id);
    if (stop) orderedStops.push(stop);
  }

  const geometry: LatLng[] = [];
  const legStartVertexIndex: number[] = [];
  const legDistances: number[] = [];
  for (const leg of response.legs) {
    legDistances.push(leg.distanceMeters);
    if (geometry.length === 0) {
      legStartVertexIndex.push(0);
      geometry.push(...leg.geometry);
    } else {
      // Uç nokta paylaşımı: leg'in ilk noktası polyline son noktasıyla
      // aynıysa tekrar EKLENMEZ (çift vertex'te sahte sıfır segment olmaz).
      // Leg'in GERÇEK başlangıç vertex'i paylaşılan noktanın kendisidir.
      const first = leg.geometry[0] as LatLng;
      const last = geometry[geometry.length - 1] as LatLng;
      const shared =
        first.lat === last.lat && first.lng === last.lng;
      legStartVertexIndex.push(shared ? geometry.length - 1 : geometry.length);
      geometry.push(...(shared ? leg.geometry.slice(1) : leg.geometry));
    }
  }

  return {
    orderedIds: response.orderedStopIds,
    legStartVertexIndex,
    legDistances,
    geometry,
    public: {
      orderedStops,
      totalDistanceMeters: response.totalDistanceMeters,
      totalDurationMin: response.totalDurationMin,
      approximate: response.approximate,
      routeLinePoints: geometry,
    },
  };
}

/** segmentIndex → güncel leg index'i (en büyük start ≤ segmentIndex). */
function legIndexForSegment(plan: InternalPlan, segmentIndex: number): number {
  let legIndex = 0;
  for (let k = 0; k < plan.legStartVertexIndex.length; k++) {
    if (plan.legStartVertexIndex[k]! <= segmentIndex) legIndex = k;
  }
  return legIndex;
}

// ═══════════════ Kontrolör ═══════════════

export interface RouteNavigatorController {
  getState(): RouteNavigatorState;
  subscribe(listener: () => void): Unsubscribe;
  /** İlk optimize çağrısı (mount; idempotent; destroy sonrası remount destekli). */
  mount(): void;
  /** Hata durumundan yeniden dene (başlangıç duraklarıyla). */
  retry(): void;
  /** Canlı takibi başlat (approximate modda yalnız konum markerı). */
  start(): void;
  /** Canlı takibi durdur; rota ve son konum yerinde kalır. */
  stop(): void;
  /** Kalan abonelikleri/zamanlayıcıları temizler; geç yanıtlar yok sayılır. */
  destroy(): void;
}

export function createRouteNavigatorController(
  config: NavigatorConfig,
  deps: NavigatorDeps,
): RouteNavigatorController {
  const stopsById = new Map<string, NavigatorStop>();
  for (const stop of config.stops) stopsById.set(stop.id, stop);

  let state: RouteNavigatorState = INITIAL_NAVIGATOR_STATE;
  const listeners = new Set<() => void>();

  let plan: InternalPlan | null = null;
  let offRouteState: OffRouteState = INITIAL_OFF_ROUTE_STATE;
  let mounted = false;
  let destroyed = false;
  let unsubWatch: Unsubscribe | null = null;

  /**
   * Optimize istek nesil sayacı: yeniden mount/retry/reroute sonrası GEÇ
   * çözülen eski isteklerin yanıtları düşürülür (stale response yarışı).
   */
  let optimizeSeq = 0;

  // Throttle durumu (leading + trailing edge).
  let lastAcceptedTimestampMs: number | null = null;
  let pendingRead: GeolocationRead | null = null;
  let trailingTimer: ReturnType<typeof setTimeout> | null = null;

  function setState(patch: Partial<RouteNavigatorState>): void {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }

  /** Geçilen durağa göre türetilmiş alanları yeniden hesaplar. */
  function recomputeProgress(nextPlan: InternalPlan, legIndex: number): void {
    const passedCount = Math.min(legIndex, nextPlan.public.orderedStops.length);
    // Geçilen duraklar reroute isteklerinin DIŞINDA tutulur; bilinmeyen
    // id'ler atlanır (fail-closed — uydurma durak YOK).
    const remainingIds = nextPlan.orderedIds.slice(
      Math.min(legIndex, nextPlan.orderedIds.length),
    );
    const remainingStops: NavigatorStop[] = [];
    for (const id of remainingIds) {
      const stop = stopsById.get(id);
      if (stop) remainingStops.push(stop);
    }
    let remainingDistanceMeters = 0;
    for (let k = legIndex; k < nextPlan.legDistances.length; k++) {
      remainingDistanceMeters += nextPlan.legDistances[k]!;
    }
    setState({
      passedCount,
      remainingStops,
      remainingDistanceMeters,
    });
  }

  function applyPlan(
    response: ParsedOptimizeResponse,
    requestStart: LatLng | undefined,
    resetOffRoute: boolean,
  ): void {
    plan = buildPlan({ response, requestStart, stopsById });
    if (resetOffRoute) {
      offRouteState = INITIAL_OFF_ROUTE_STATE;
    }
    setState({
      status: 'ready',
      error: null,
      plan: plan.public,
      passedCount: 0,
      remainingStops: plan.public.orderedStops,
      remainingDistanceMeters: plan.public.totalDistanceMeters,
    });
  }

  function runOptimize(request: OptimizeRequestBody): void {
    const seq = ++optimizeSeq;
    let timedOut = false;
    // İstemci üst sınırı: asılan istek OPTIMIZE_TIMEOUT_MS sonunda
    // vazgeçilir → hata durumu (sonsuz loading imkânsız).
    const timer = setTimeout(() => {
      timedOut = true;
      if (destroyed || seq !== optimizeSeq) return;
      setState({
        status: 'error',
        error: { kind: 'routing', message: null },
      });
    }, OPTIMIZE_TIMEOUT_MS);
    deps
      .optimize(request)
      .then((response) => {
        clearTimeout(timer);
        if (destroyed || timedOut || seq !== optimizeSeq) return;
        applyPlan(response, request.start, true);
      })
      .catch((err: unknown) => {
        clearTimeout(timer);
        if (destroyed || timedOut || seq !== optimizeSeq) return;
        if (err instanceof OptimizeServiceError) {
          setState({
            status: 'error',
            error: { kind: 'routing', message: err.safeMessage },
          });
        } else if (
          err instanceof OptimizeInvalidResponseError ||
          err instanceof OptimizeTimeoutError
        ) {
          setState({
            status: 'error',
            error: { kind: 'routing', message: null },
          });
        } else {
          // OptimizeTransportError (fetch hatası/offline) veya beklenmeyen
          // hata → offline zarfı (ayrı kullanıcı mesajı).
          setState({ status: 'error', error: { kind: 'offline' } });
        }
      });
  }

  function optimizeInitial(): void {
    // Server 2..25 kuralının client aynası (fail-closed erken savunma):
    // 0/1 durakla İSTEK GÖNDERİLMEZ — doğrudan güvenli hata ekranı.
    if (config.stops.length < MIN_NAVIGATOR_STOPS) {
      setState({
        status: 'error',
        error: { kind: 'routing', message: null },
        plan: null,
        passedCount: 0,
        remainingStops: [],
        remainingDistanceMeters: null,
      });
      return;
    }
    setState({
      status: 'loading',
      error: null,
      plan: null,
      passedCount: 0,
      remainingStops: [],
      remainingDistanceMeters: null,
      rerouting: false,
      rerouteError: null,
    });
    runOptimize({
      stops: config.stops.map((stop) => ({
        id: stop.id,
        lat: stop.lat,
        lng: stop.lng,
      })),
      // start opsiyonel: yoksa gövdeye ALINMAZ (server: start = stops[0]).
      ...(config.start !== undefined ? { start: config.start } : {}),
      transportMode: config.transportMode,
    });
  }

  function clearTrailing(): void {
    if (trailingTimer !== null) {
      clearTimeout(trailingTimer);
      trailingTimer = null;
    }
    pendingRead = null;
    lastAcceptedTimestampMs = null;
  }

  /** Tek bir kabul edilmiş konum okumasını işler (marker + off-route). */
  function acceptRead(read: GeolocationRead): void {
    setState({
      userLocation: {
        position: read.position,
        accuracyMeters: read.accuracyMeters,
        ...(read.headingDeg !== undefined ? { headingDeg: read.headingDeg } : {}),
      },
    });

    // approximate (local provider) → canlı navigasyon KAPALI: statik çizgi +
    // konum markerı; off-route değerlendirmesi YAPILMAZ, reroute YOK.
    if (
      config.approximate ||
      state.navigation !== 'active' ||
      plan === null ||
      plan.geometry.length < 2
    ) {
      return;
    }

    let evaluation;
    try {
      evaluation = evaluateOffRoute({
        read: {
          position: read.position,
          accuracyMeters: read.accuracyMeters,
          ...(read.speedMps !== undefined ? { speedMps: read.speedMps } : {}),
          timestampMs: read.timestampMs,
        },
        route: plan.geometry,
        transportMode: config.transportMode,
        state: offRouteState,
      });
    } catch {
      // Geçersiz geometri vb. — statik rota korunur (fail-safe).
      return;
    }

    offRouteState = evaluation.state;
    const legIndex = legIndexForSegment(plan, offRouteState.segmentIndex);
    recomputeProgress(plan, legIndex);

    if (evaluation.offRoute) {
      void reroute(read.position, read.timestampMs);
    }
  }

  /** Throttle: ~1Hz üstü güncellemeler leading+trailing edilir. */
  function offerRead(read: GeolocationRead): void {
    if (
      lastAcceptedTimestampMs === null ||
      read.timestampMs - lastAcceptedTimestampMs >= MIN_LOCATION_INTERVAL_MS
    ) {
      lastAcceptedTimestampMs = read.timestampMs;
      acceptRead(read);
      return;
    }
    pendingRead = read;
    if (trailingTimer === null) {
      const delay = Math.max(
        0,
        MIN_LOCATION_INTERVAL_MS - (read.timestampMs - lastAcceptedTimestampMs),
      );
      trailingTimer = setTimeout(() => {
        trailingTimer = null;
        const pending = pendingRead;
        pendingRead = null;
        // Durum değişmişse (stopped/destroyed) pending düşürülür.
        if (pending && !destroyed && state.navigation === 'active') {
          lastAcceptedTimestampMs = pending.timestampMs;
          acceptRead(pending);
        }
      }, delay);
    }
  }

  /**
   * Sapma sonrası yeniden optimize: KALAN duraklarla (geçilenler hariç),
   * AYNI transportMode, start = güncel konum. Cooldown offroute çekirdeğinin
   * lastRerouteAtMs alanıyla yönetilir (tetik bastırma); başarısızlıkta da
   * cooldown yazılır (istek fırtınası olmaz).
   */
  function reroute(currentPosition: LatLng, timestampMs: number): void {
    if (destroyed || state.rerouting || plan === null) return;
    const remaining = state.remainingStops;
    if (remaining.length < 2) {
      // Tek/ sıfır durak kaldı → optimize edilecek şey yok; mevcut çizgi
      // korunur (server 2..25 sınırı — §8.3).
      return;
    }
    setState({ rerouting: true, rerouteError: null });
    const seq = ++optimizeSeq; // asılı eski isteklerin yanıtını düşür
    let timedOut = false;
    // İstemci üst sınırı: asılan reroute da "yeniden hesaplanıyor…"
    // durumunda SONSUZ bekleyemez — timeout'ta mevcut rota korunur.
    const timer = setTimeout(() => {
      timedOut = true;
      if (destroyed || seq !== optimizeSeq) return;
      offRouteState = {
        ...offRouteState,
        breachCount: 0,
        firstBreachAtMs: null,
        lastRerouteAtMs: timestampMs,
      };
      setState({ rerouting: false, rerouteError: 'routing' });
    }, OPTIMIZE_TIMEOUT_MS);
    deps
      .optimize({
        stops: remaining.map((stop) => ({
          id: stop.id,
          lat: stop.lat,
          lng: stop.lng,
        })),
        start: currentPosition,
        transportMode: config.transportMode,
      })
      .then((response) => {
        clearTimeout(timer);
        if (destroyed || timedOut || seq !== optimizeSeq) return;
        // Yeni plan kullanıcının konumundan başlar → segment ilerlemesi sıfır.
        applyPlan(response, currentPosition, true);
        offRouteState = {
          ...INITIAL_OFF_ROUTE_STATE,
          lastRerouteAtMs: timestampMs,
        };
        setState({ rerouting: false, rerouteError: null });
      })
      .catch((err: unknown) => {
        clearTimeout(timer);
        if (destroyed || timedOut || seq !== optimizeSeq) return;
        // Mevcut rota KORUNUR; hata kullanıcıya iletilir; cooldown yazılır.
        offRouteState = {
          ...offRouteState,
          breachCount: 0,
          firstBreachAtMs: null,
          lastRerouteAtMs: timestampMs,
        };
        setState({
          rerouting: false,
          rerouteError:
            err instanceof OptimizeServiceError ||
            err instanceof OptimizeInvalidResponseError ||
            err instanceof OptimizeTimeoutError
              ? 'routing'
              : 'offline',
        });
      });
  }

  function onGeolocationUpdate(update: GeolocationUpdate): void {
    if (destroyed) return;
    if (!update.ok) {
      // Hatalar throttle'e TABİ DEĞİL (anlaşılır anında gösterilir).
      if (update.code === 'permission_denied') {
        // İzin reddi kalıcıdır: takip durur, rota STATİK kalır (görev kuralı).
        unsubWatch?.();
        unsubWatch = null;
        setState({ gps: 'denied', navigation: 'stopped' });
        return;
      }
      if (update.code === 'unsupported') {
        unsubWatch?.();
        unsubWatch = null;
        setState({ gps: 'unsupported', navigation: 'stopped' });
        return;
      }
      // position_unavailable / timeout: geçici olabilir → izle devam.
      setState({ gps: 'unavailable' });
      return;
    }
    if (state.gps !== 'active') setState({ gps: 'active' });
    offerRead(update.data);
  }

  return {
    getState(): RouteNavigatorState {
      return state;
    },
    subscribe(listener: () => void): Unsubscribe {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    mount(): void {
      if (destroyed) {
        // React StrictMode (dev) effect'i mount → cleanup(destroy) → mount
        // dizisiyle ÇALIŞTIRIR — aynı kontrolör örneğinde. Kalıcı
        // "destroyed" zehirlemesi ikinci mount'un optimize çağrısını
        // engeller ve "Rota hesaplanıyor…" SONSUZ loading üretir (API
        // düzgün 503 döndürse bile hata ekranı çıkmaz). Yeniden mount =
        // yeni yaşam döngüsü (HMR fast-refresh dahil): durum sıfırlanır,
        // optimize yeniden başlar. Gerçek unmount'ta mount bir daha
        // çağrılmaz (bileşen örneği yok olur) → kalıcı destroy semantiği
        // korunur.
        destroyed = false;
        mounted = false;
        plan = null;
        offRouteState = INITIAL_OFF_ROUTE_STATE;
        state = INITIAL_NAVIGATOR_STATE;
        clearTrailing();
      }
      if (mounted || destroyed) return;
      mounted = true;
      optimizeInitial();
    },
    retry(): void {
      if (destroyed) return;
      optimizeInitial();
    },
    start(): void {
      if (destroyed || state.navigation === 'active') return;
      if (plan === null) return; // rota yoksa canlı takip başlamaz
      setState({ navigation: 'active', gps: 'active' });
      void deps
        .watch((update) => onGeolocationUpdate(update), {
          highAccuracy: true,
        })
        .then((unsubscribe) => {
          // start→stop→(geç çözülen watch) yarışı: abonelik hemen kapanır.
          if (destroyed || state.navigation !== 'active') {
            unsubscribe();
            return;
          }
          unsubWatch = unsubscribe;
        })
        .catch(() => {
          if (!destroyed && state.navigation === 'active') {
            setState({ gps: 'unsupported', navigation: 'stopped' });
          }
        });
    },
    stop(): void {
      if (destroyed) return;
      unsubWatch?.();
      unsubWatch = null;
      clearTrailing();
      setState({ navigation: 'stopped' });
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      unsubWatch?.();
      unsubWatch = null;
      clearTrailing();
      listeners.clear();
    },
  };
}
