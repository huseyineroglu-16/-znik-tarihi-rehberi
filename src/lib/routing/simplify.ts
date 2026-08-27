import type { LatLng } from '@/lib/providers/types';
import { haversineMeters } from '@/lib/routing/optimize';

/**
 * Rota geometrisi basitleştirme — saf yardımcılar (görev T4).
 *
 * Sahiplik: backend-api (API yanıtı boyut güvenliği). Tek kanonik
 * implementasyondur — route katmanları/adapter'lar bunu yeniden
 * uygulamaz (AGENTS.md §4). Tarayıcı/Node API'si YOK.
 *
 * Amaç: /api/routes/optimize yanıtı `legs[].geometry` taşıdığından
 * (additive şema değişimi) toplam nokta sayısına üst sınır koymak;
 * aşılırsa Douglas-Peucker (~2 m tolerans) + gerekiyorsa uniform
 * thinning ile basitleştirme. Leg uçları (durak noktaları) daima
 * korunur; mesafe/süre değerleri Directions'tan gelir ve DEĞİŞTİRİLMEZ.
 */

/** Yanıt başına toplam geometri noktası üst sınırı (tüm leg'ler toplamı). */
export const MAX_ROUTE_GEOMETRY_POINTS = 5000;

/** Douglas-Peucker mesafe toleransı (metre). */
export const GEOMETRY_SIMPLIFY_TOLERANCE_M = 2;

const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (deg: number): number => (deg * Math.PI) / 180;

/**
 * Nokta-doğru parçası mesafesi (metre). 2 m ölçeğinde ve şehir
 * mesafelerinde equirectangular yerel izdüşüm hatası ihmal
 * edilebilir (< mm); küre yüzeyi tam çözümü gereksizdir.
 */
export function pointToSegmentMeters(
  p: LatLng,
  a: LatLng,
  b: LatLng,
): number {
  if (a.lat === b.lat && a.lng === b.lng) {
    return haversineMeters(p, a);
  }
  // a referansına yerel izdüşüm: a → (0,0)
  const bx =
    toRad(b.lng - a.lng) * EARTH_RADIUS_M * Math.cos(toRad(a.lat));
  const by = toRad(b.lat - a.lat) * EARTH_RADIUS_M;
  const px =
    toRad(p.lng - a.lng) * EARTH_RADIUS_M * Math.cos(toRad(a.lat));
  const py = toRad(p.lat - a.lat) * EARTH_RADIUS_M;

  const ab2 = bx * bx + by * by;
  let t = (px * bx + py * by) / ab2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - t * bx;
  const dy = py - t * by;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Iteratif Douglas-Peucker: tolerans (metre) içinde kalan ara noktaları
 * atar; uç noktalar daima korunur. Stack tabanlıdır (derin rekürsiyon yok).
 */
export function douglasPeucker(
  points: readonly LatLng[],
  toleranceMeters: number,
): LatLng[] {
  const n = points.length;
  if (n <= 2) return points.slice();

  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: Array<readonly [number, number]> = [[0, n - 1]];

  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start < 2) continue;
    let maxDistance = -1;
    let maxIndex = -1;
    for (let i = start + 1; i < end; i++) {
      const d = pointToSegmentMeters(
        points[i]!,
        points[start]!,
        points[end]!,
      );
      if (d > maxDistance) {
        maxDistance = d;
        maxIndex = i;
      }
    }
    if (maxIndex >= 0 && maxDistance > toleranceMeters) {
      keep[maxIndex] = 1;
      stack.push([start, maxIndex], [maxIndex, end]);
    }
  }

  const out: LatLng[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(points[i]!);
  }
  return out;
}

/**
 * Uniform thinning: nokta sayısını `maxPoints`'a indirir (uçlar korunur,
 * arası mümkün olduğunca eşit aralıklı seçilir). Douglas-Peucker sonrası
 * hâlâ bütçe aşımı varsa kullanılan sert üst sınır adımıdır.
 */
export function uniformThin(
  points: readonly LatLng[],
  maxPoints: number,
): LatLng[] {
  const n = points.length;
  const budget = Math.max(2, maxPoints);
  if (n <= budget) return points.slice();

  const out: LatLng[] = [points[0]!];
  const step = (n - 1) / (budget - 1);
  let lastIndex = 0;
  for (let i = 1; i < budget - 1; i++) {
    const index = Math.round(i * step);
    if (index > lastIndex && index < n - 1) {
      out.push(points[index]!);
      lastIndex = index;
    }
  }
  out.push(points[n - 1]!);
  return out;
}

export interface RouteGeometrySimplifyOptions {
  /** Tüm leg geometrileri toplam nokta üst sınırı. */
  readonly maxTotalPoints: number;
  /** Douglas-Peucker toleransı (metre). */
  readonly toleranceMeters: number;
}

/**
 * Leg geometrilerini toplam nokta bütçesine göre basitleştirir:
 *  1. Toplam ≤ üst sınır → dokunmaz (kopya döner).
 *  2. Aşım varsa her leg önce Douglas-Peucker (tolerans) ile sadeleşir,
 *     sonra orantılı leg bütçesini (min 2 — leg uçları) aşarsa uniform
 *     thinning ile sert sınıra iner.
 * Leg uç noktaları (duraklar) her adımda korunur.
 */
export function simplifyRouteLegGeometries(
  legs: readonly (readonly LatLng[])[],
  options: RouteGeometrySimplifyOptions,
): LatLng[][] {
  const total = legs.reduce((sum, leg) => sum + leg.length, 0);
  if (total <= options.maxTotalPoints) {
    return legs.map((leg) => leg.slice());
  }

  // Orantılı leg bütçeleri (min 2: leg'in iki ucu zorunlu).
  const budgets = legs.map((leg) =>
    Math.max(2, Math.floor((leg.length * options.maxTotalPoints) / total)),
  );
  // Yuvarlama/min-2 taşması: en büyük bütçeleri 1'er kıs (min 2 altına inmez).
  let budgetSum = budgets.reduce((a, b) => a + b, 0);
  while (budgetSum > options.maxTotalPoints) {
    let largestIndex = -1;
    let largestValue = 1;
    for (let i = 0; i < budgets.length; i++) {
      if (budgets[i]! > largestValue) {
        largestValue = budgets[i]!;
        largestIndex = i;
      }
    }
    if (largestIndex < 0) break; // tüm bütçeler min'de (≤ legs*2 nokta)
    budgets[largestIndex]! -= 1;
    budgetSum -= 1;
  }

  return legs.map((leg, i) => {
    const simplified = douglasPeucker(leg, options.toleranceMeters);
    const budget = budgets[i]!;
    return simplified.length <= budget
      ? simplified
      : uniformThin(simplified, budget);
  });
}
