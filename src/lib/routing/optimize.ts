import type {
  LatLng,
  OptimizedRoute,
  RouteLeg,
  RouteStopInput,
  TransportMode,
} from '@/lib/providers/types';

/**
 * Yerel rota durak sıralama optimizasyonu — saf fonksiyonlar (spec §8.3
 * POST /api/routes/optimize; ertelenen gereksinim).
 *
 * Sahiplik: map-3d-pwa (RoutingProvider'ın yerel implementasyon çekirdeği).
 * Tarayıcı/Node API'si YOK — aynı kod hem server API hem client provider
 * tarafından yeniden kullanılır (AGENTS.md §4 tek kanonik implementasyon).
 *
 * Gerekçe (yerel nearest-neighbor + 2-opt çekirdeği):
 *  - Durak SIRASI her sağlayıcıda bu kanonik çekirdekle belirlenir:
 *    hem yerel RoutingProvider hem Mapbox Directions adapter'ı
 *    (src/lib/providers/routing/mapbox-directions.ts) yalnızca sırayı
 *    buradan alır (AGENTS.md §4 tek kanonik implementasyon).
 *  - Yerel sağlayıcı (ROUTING_PROVIDER=local) harici API çağrısı yapmaz —
 *    koordinatlar üçüncü tarafa İLETİLMEZ (spec §16.2); mesafe/süre
 *    Haversine düz çizgi yaklaşımıdır (approximate: true).
 *  - Mapbox Directions seçiliyken koordinatlar anlık olarak Mapbox'a
 *    iletilir — bilinçli, ADR-0010 ile belgelenmiş sapma (kimlik yok,
 *    saklanmaz, yalnızca rota amacı); ayrıntı docs/adr/ altındadır.
 *  - Deterministik ve hızlıdır (≤25 durak, §8.3 sınırı).
 *
 * Mesafe: Haversine (büyük daire) — spec'in mesafe hesabı gereksinimi.
 * Süre: ulaşım moduna bağlı ortalama şehir-içi hız varsayımı (trafik modeli
 * YOK; yanıt "tahmini" olarak sunulur).
 */

/** Şehir içi ortalama hız varsayımları (km/s) — spec §7.10 transport whitelist. */
export const TRANSPORT_SPEED_KMH: Readonly<Record<TransportMode, number>> = {
  walking: 4.5,
  bike: 15,
  car: 30,
};

/** spec §8.3: durak sayısı üst sınırı (input validation API katmanında da zorlanır). */
export const MAX_ROUTE_STOPS = 25;
export const MIN_ROUTE_STOPS = 2;

const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (deg: number): number => (deg * Math.PI) / 180;

/** Haversine büyük daire mesafesi (metre). */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function legBetween(
  from: LatLng,
  to: LatLng,
  speedKmh: number,
): RouteLeg {
  const distanceMeters = haversineMeters(from, to);
  return {
    distanceMeters: Math.round(distanceMeters),
    durationMin: Math.round((distanceMeters / 1000 / speedKmh) * 60),
    geometry: [from, to],
  };
}

/** Deterministik nearest-neighbor başlangıç sırası (eşitlikte index kırığı). */
function nearestNeighborOrder(
  stops: readonly RouteStopInput[],
  start: LatLng,
): number[] {
  const unvisited = new Set<number>(stops.keys());
  const order: number[] = [];
  let cursor = start;
  while (unvisited.size > 0) {
    let best = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const i of unvisited) {
      const d = haversineMeters(cursor, stops[i]!.position);
      if (d < bestDist || (d === bestDist && best >= 0 && i < best)) {
        best = i;
        bestDist = d;
      }
    }
    unvisited.delete(best);
    order.push(best);
    cursor = stops[best]!.position;
  }
  return order;
}

/**
 * 2-opt iyileştirme: verilen sabit uçlar arasında toplam mesafeyi
 * azaltan kenar takasları uygular (yerel optimum). `lockedStart`/`lockedEnd`
 * true ise sıranın ilk/son durakları değiştirilemez.
 */
function twoOpt(
  points: readonly LatLng[],
  order: number[],
  lockedStart: boolean,
  lockedEnd: boolean,
): number[] {
  const n = order.length;
  if (n < 3) return order;
  const dist = (i: number, j: number): number =>
    haversineMeters(points[i]!, points[j]!);

  let improved = true;
  let guard = 0;
  // Güvenlik valfi: en kötü durumda da polinomik sınırlı kalsın (n≤25).
  const maxIterations = 10_000;

  while (improved && guard < maxIterations) {
    improved = false;
    guard += 1;
    for (let i = lockedStart ? 1 : 0; i < n - 1; i++) {
      for (let j = i + 1; j < (lockedEnd ? n - 1 : n); j++) {
        const a = i === 0 ? -1 : order[i - 1]!;
        const b = order[i]!;
        const c = order[j]!;
        const d = j + 1 < n ? order[j + 1]! : -1;
        const current =
          (a >= 0 ? dist(a, b) : 0) + (d >= 0 ? dist(c, d) : 0);
        const reversed =
          (a >= 0 ? dist(a, c) : 0) + (d >= 0 ? dist(b, d) : 0);
        if (reversed + 1e-9 < current) {
          // order[i..j] segmentini ters çevir
          for (let lo = i, hi = j; lo < hi; lo++, hi--) {
            const tmp = order[lo]!;
            order[lo] = order[hi]!;
            order[hi] = tmp;
          }
          improved = true;
        }
      }
    }
  }
  return order;
}

export interface OptimizeStopsInput {
  readonly stops: readonly RouteStopInput[];
  readonly start?: LatLng;
  readonly end?: LatLng;
  readonly transportMode: TransportMode;
}

/**
 * Durakları optimize eder: NN kurulum + 2-opt iyileştirme.
 * Sonuç yalnızca sıra + mesafe/süre içerir — konum SAKLANMAZ (spec §16.2;
 * bu fonksiyon durum tutmaz, çağıran da tutmamalıdır).
 */
export function optimizeStopOrder(input: OptimizeStopsInput): OptimizedRoute {
  const { stops, transportMode } = input;
  if (stops.length < MIN_ROUTE_STOPS || stops.length > MAX_ROUTE_STOPS) {
    throw new RangeError(
      `stops length must be ${MIN_ROUTE_STOPS}..${MAX_ROUTE_STOPS}`,
    );
  }

  const speedKmh = TRANSPORT_SPEED_KMH[transportMode];
  const hasStart = input.start !== undefined;
  const hasEnd = input.end !== undefined;
  const nnStartPoint = hasStart ? input.start! : stops[0]!.position;

  // Nokta uzayı: [duraklar..., (?startPoint), (?endPoint)]
  const n = stops.length;
  const points: LatLng[] = stops.map((s) => s.position);
  let startIdx = -1;
  if (hasStart) {
    startIdx = points.length;
    points.push(input.start!);
  }
  let endIdx = -1;
  if (hasEnd) {
    endIdx = points.length;
    points.push(input.end!);
  }

  const nn = nearestNeighborOrder(stops, nnStartPoint);
  // Sabit start/end uçları 2-opt yoluna dahil edilir: böylece uç noktalar
  // sabit kalırken ara duraklar gerçek start→duraklar→end mesafesine göre
  // optimize edilir ve start belirtilmediğinde fazladan bacak oluşmaz.
  const initialPath: number[] = [
    ...(hasStart ? [startIdx] : []),
    ...nn,
    ...(hasEnd ? [endIdx] : []),
  ];
  const pathIndexes = twoOpt(points, initialPath, hasStart, hasEnd);
  const optimized = pathIndexes.filter((idx) => idx < n);

  const legs: RouteLeg[] = [];
  let totalDistanceMeters = 0;
  let totalDurationMin = 0;
  for (let k = 0; k + 1 < pathIndexes.length; k++) {
    const leg = legBetween(
      points[pathIndexes[k]!]!,
      points[pathIndexes[k + 1]!]!,
      speedKmh,
    );
    legs.push(leg);
    totalDistanceMeters += leg.distanceMeters;
    totalDurationMin += leg.durationMin;
  }

  return {
    orderedStopIds: optimized.map((i) => stops[i]!.id),
    legs,
    totalDistanceMeters: Math.round(totalDistanceMeters),
    totalDurationMin: Math.round(totalDurationMin),
  };
}
