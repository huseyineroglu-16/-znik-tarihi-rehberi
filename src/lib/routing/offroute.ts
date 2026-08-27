/**
 * Sapma (off-route) algılama karar durum makinesi — saf fonksiyon
 * (spec §8.3 rota takibi; canlı navigasyon çekirdeği).
 *
 * Sahiplik: map-3d-pwa (routing çekirdeğinin saf parçası).
 * Harici bağımlılık YOK; tarayıcı/Node API'si YOK. Zaman VEYA state
 * taşımaz — durum ÇAĞIRANDA kalır (pure reducer); aynı çekirdek web ve
 * (ileride) Capacitor provider'ında yeniden kullanılır (AGENTS.md §4).
 *
 * Kurallar (göreve göre sabitlenmiş, BELGELENMİŞ karar kontratı):
 *  - Eşikler transportMode bazlı: walking 35m, bike 45m, car 55m.
 *  - accuracyMeters > eşik → okuma KARAR İÇİN yok sayılır (durum değişmez).
 *  - speedMps < 0.5 → breach SAYILMAZ (duraklanan kullanıcı tetiklenmez);
 *    ancak okuma on-route ise sayaç yine sıfırlanır.
 *  - breach → sayaç++; 3 ardışık breach VEYA ilk breach'ten ≥10s →
 *    offRoute=true (hysteresis: 2 breach tek başına tetiklemez).
 *  - Başarılı on-route okuma → sayaç/ilk-breach zamanı sıfırlanır.
 *  - reroute sonrası 15sn cooldown içinde offRoute TETİKLENMEZ
 *    (sayaç birikmeye devam eder; yalnız tetik bastırılır).
 *
 * Rota ilerlemesi: en yakın segment index'i monoton artar (geri dönüş YOK);
 * `state.segmentIndex` çağıranın sakladığı kalan-geometri index'idir.
 */

import { pointToPolylineMeters } from '@/lib/routing/geometry';
import type { LatLng, TransportMode } from '@/lib/providers/types';

/** TransportMode bazlı sapma eşiği (metre). */
export const OFF_ROUTE_THRESHOLD_METERS: Readonly<Record<TransportMode, number>> = {
  walking: 35,
  bike: 45,
  car: 55,
};

/** Ardışık breach sayısı tetik eşiği. */
export const OFF_ROUTE_BREACH_TRIGGER_COUNT = 3;
/** Tek breach'in tetiklediği süre (ms). */
export const OFF_ROUTE_BREACH_DURATION_MS = 10_000;
/** Reroute sonrası off-route tetik cooldown'u (ms). */
export const REROUTE_COOLDOWN_MS = 15_000;
/** Bu hızın altındaki okumalar breach SAYILMAZ (m/s). */
export const STATIONARY_SPEED_MPS = 0.5;

export interface OffRouteState {
  /** Ardışık breach sayacı (on-route okumada sıfırlanır). */
  readonly breachCount: number;
  /** İlk breach'in okuma zamanı (ms); sayaç sıfırdaysa null. */
  readonly firstBreachAtMs: number | null;
  /** Son başarılı reroute zamanı (ms); hiç reroute yoksa null. */
  readonly lastRerouteAtMs: number | null;
  /** Kalan rota geometrisi içinde en yakın segment başlangıç index'i (monoton artar). */
  readonly segmentIndex: number;
}

export const INITIAL_OFF_ROUTE_STATE: OffRouteState = {
  breachCount: 0,
  firstBreachAtMs: null,
  lastRerouteAtMs: null,
  segmentIndex: 0,
};

export interface OffRouteInput {
  readonly read: {
    readonly position: LatLng;
    readonly accuracyMeters: number;
    readonly speedMps?: number;
    readonly timestampMs: number;
  };
  /** Kalan rota geometrisi (≥2 nokta; çağıran geçersiz geometriyi reddeder). */
  readonly route: readonly LatLng[];
  readonly transportMode: TransportMode;
  readonly state: OffRouteState;
}

export interface OffRouteEvaluation {
  /** Bu okuma sonucunda sapma kararı. */
  readonly offRoute: boolean;
  /** Reducer'ın yeni durumu (çağıran saklar). */
  readonly state: OffRouteState;
  /** Rota (en yakın segment) mesafesi, metre; accuracy-yok-sayılan okumada null. */
  readonly distanceMeters: number | null;
  /** true → okuma accuracy eşiği nedeniyle karar için yok sayıldı. */
  readonly readingIgnored: boolean;
}

/** Geçersiz rota geometrisi (<2 nokta) — fail-closed, sessizce veri uydurulmaz. */
export class OffRouteInvalidRouteError extends Error {
  constructor() {
    super('offroute: route geometry must have at least 2 points');
    this.name = 'OffRouteInvalidRouteError';
  }
}

/**
 * Tek bir konum okumasını değerlendirir. Saf: aynı girdi → aynı çıktı;
 * zaman kaynağı olarak yalnızca `read.timestampMs` kullanılır.
 */
export function evaluateOffRoute(input: OffRouteInput): OffRouteEvaluation {
  const { read, route, transportMode, state } = input;
  if (route.length < 2) throw new OffRouteInvalidRouteError();

  const threshold = OFF_ROUTE_THRESHOLD_METERS[transportMode];
  const inCooldown =
    state.lastRerouteAtMs !== null &&
    read.timestampMs - state.lastRerouteAtMs < REROUTE_COOLDOWN_MS;
  const isStationary =
    read.speedMps !== undefined && read.speedMps < STATIONARY_SPEED_MPS;

  // 1) Accuracy kapısı: eşikten büyük belirsizlik → karar yok (durum aynen korunur)
  if (!(read.accuracyMeters <= threshold)) {
    return {
      offRoute: false,
      state,
      distanceMeters: null,
      readingIgnored: true,
    };
  }

  // 2) Mesafe + monoton segment ilerletme (state.segmentIndex'ten ileri taranır)
  const nearest = pointToPolylineMeters(read.position, route, state.segmentIndex);
  const segmentIndex = Math.max(state.segmentIndex, nearest.segmentIndex);
  const onRoute = nearest.distanceMeters <= threshold;

  // 3) On-route: sayaç sıfırla (düşük hızlı okuma da dahil — kanıt kanıttır)
  if (onRoute) {
    return {
      offRoute: false,
      state: {
        ...state,
        breachCount: 0,
        firstBreachAtMs: null,
        segmentIndex,
      },
      distanceMeters: nearest.distanceMeters,
      readingIgnored: false,
    };
  }

  // 4) Duraklayan kullanıcı: breach SAYILMAZ, mevcut sayaç korunur
  //    (segment ilerlemesi yine güncellenir — konum kanıtı geçerli).
  if (isStationary) {
    return {
      offRoute: false,
      state: { ...state, segmentIndex },
      distanceMeters: nearest.distanceMeters,
      readingIgnored: false,
    };
  }

  // 5) Breach: sayaç artır; 3 ardışık VEYA ilk breach'ten ≥10s → tetik.
  //    Cooldown içinde tetik BASTIRILIR (sayaç birikmeye devam eder).
  const breachCount = state.breachCount + 1;
  const firstBreachAtMs = state.firstBreachAtMs ?? read.timestampMs;
  const durationBreached =
    read.timestampMs - firstBreachAtMs >= OFF_ROUTE_BREACH_DURATION_MS;
  const countBreached = breachCount >= OFF_ROUTE_BREACH_TRIGGER_COUNT;
  const nextState: OffRouteState = {
    ...state,
    breachCount,
    firstBreachAtMs,
    segmentIndex,
  };
  return {
    offRoute: !inCooldown && (countBreached || durationBreached),
    state: nextState,
    distanceMeters: nearest.distanceMeters,
    readingIgnored: false,
  };
}
