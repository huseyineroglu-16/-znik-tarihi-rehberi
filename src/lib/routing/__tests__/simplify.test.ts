import { describe, expect, it } from 'vitest';
import {
  GEOMETRY_SIMPLIFY_TOLERANCE_M,
  MAX_ROUTE_GEOMETRY_POINTS,
  douglasPeucker,
  pointToSegmentMeters,
  simplifyRouteLegGeometries,
  uniformThin,
} from '@/lib/routing/simplify';
import type { LatLng } from '@/lib/providers/types';

/**
 * Geometri basitleştirici testleri (görev T4 — yanıt boyut güvenliği).
 * Koordinatlar İznik ölçeğinde (~40.4, ~29.7).
 */

const A: LatLng = { lat: 40.44, lng: 29.72 };
const B: LatLng = { lat: 40.43, lng: 29.72 };

/** A→B doğrusu üzerinde `n` eşit aralıklı nokta. */
function linePoints(n: number, offsetLat = 0): LatLng[] {
  return Array.from({ length: n }, (_, i) => ({
    lat: A.lat + ((B.lat - A.lat) * i) / (n - 1) + offsetLat,
    lng: A.lng + ((B.lng - A.lng) * i) / (n - 1),
  }));
}

describe('pointToSegmentMeters', () => {
  it('doğru üzerindeki nokta → ~0 m', () => {
    const mid = { lat: (A.lat + B.lat) / 2, lng: (A.lng + B.lng) / 2 };
    expect(pointToSegmentMeters(mid, A, B)).toBeLessThan(0.01);
  });

  it('doğrudan ~10 m sapmış nokta → ~10 m', () => {
    // 0.00012 lng ≈ 10 m (lat 40.44'te cos düzeltmesiyle)
    const p = { lat: (A.lat + B.lat) / 2, lng: (A.lng + B.lng) / 2 + 0.00012 };
    expect(pointToSegmentMeters(p, A, B)).toBeGreaterThan(9);
    expect(pointToSegmentMeters(p, A, B)).toBeLessThan(11);
  });

  it('dejenere segment (a === b) → nokta-nokta mesafesi', () => {
    const p = { lat: A.lat + 0.00009, lng: A.lng };
    expect(pointToSegmentMeters(p, A, A)).toBeGreaterThan(9);
    expect(pointToSegmentMeters(p, A, A)).toBeLessThan(11);
  });
});

describe('douglasPeucker', () => {
  it('doğrusal (kolineer) yoğun noktalar → yalnızca uçlar kalır', () => {
    const points = linePoints(1000);
    const result = douglasPeucker(points, GEOMETRY_SIMPLIFY_TOLERANCE_M);
    expect(result).toEqual([points[0], points[points.length - 1]]);
  });

  it('tolerans dışı sapma → sapma noktası korunur', () => {
    const points = linePoints(101);
    // Orta noktayı çizgiye dik ~10 m kaydır (lng yönü; 0.00012 ≈ 10 m)
    points[50] = { lat: points[50]!.lat, lng: points[50]!.lng + 0.00012 };
    const result = douglasPeucker(points, GEOMETRY_SIMPLIFY_TOLERANCE_M);
    expect(result).toContainEqual(points[50]);
    expect(result[0]).toEqual(points[0]);
    expect(result[result.length - 1]).toEqual(points[points.length - 1]);
  });

  it('n <= 2 → dokunmaz (kopya döner)', () => {
    const points: LatLng[] = [A, B];
    expect(douglasPeucker(points, 2)).toEqual(points);
    expect(douglasPeucker([A], 2)).toEqual([A]);
  });
});

describe('uniformThin', () => {
  it('n <= bütçe → dokunmaz; uçlar daima korunur', () => {
    const points = linePoints(10);
    expect(uniformThin(points, 10)).toEqual(points);
    expect(uniformThin(points, 3)).toEqual([points[0], points[5], points[9]]);
  });

  it('büyük dizi → bütçeye iner, uçlar korunur, artan indeks', () => {
    const points = linePoints(9000);
    const result = uniformThin(points, 100);
    expect(result).toHaveLength(100);
    expect(result[0]).toEqual(points[0]);
    expect(result[99]).toEqual(points[8999]);
    for (let i = 1; i < result.length; i++) {
      // A(40.44) → B(40.43): lat monotonic azalır, indeksler artar.
      expect(result[i]!.lat).toBeLessThan(result[i - 1]!.lat);
    }
  });
});

describe('simplifyRouteLegGeometries', () => {
  it('toplam ≤ üst sınır → geometriler değişmez (içerik korunur)', () => {
    const legs = [linePoints(10), linePoints(10), linePoints(10)];
    const result = simplifyRouteLegGeometries(legs, {
      maxTotalPoints: MAX_ROUTE_GEOMETRY_POINTS,
      toleranceMeters: GEOMETRY_SIMPLIFY_TOLERANCE_M,
    });
    expect(result).toEqual(legs);
  });

  it('üst sınır aşımı → toplam ≤ üst sınır; her leg ≥ 2 nokta ve uçları korunur', () => {
    // 3 leg × 4000 nokta = 12000 > 5000; ±5.5 m zikzak DP'yi doyurur
    // (2 m toleransı zikzak noktalarını atamaz) → uniform thinning devrede.
    const zigzag = (n: number): LatLng[] =>
      Array.from({ length: n }, (_, i) => ({
        lat:
          A.lat +
          ((B.lat - A.lat) * i) / (n - 1) +
          (i % 2 === 0 ? 0.00005 : -0.00005),
        lng: A.lng + ((B.lng - A.lng) * i) / (n - 1),
      }));
    const legs = [zigzag(4000), zigzag(4000), zigzag(4000)];
    const result = simplifyRouteLegGeometries(legs, {
      maxTotalPoints: MAX_ROUTE_GEOMETRY_POINTS,
      toleranceMeters: GEOMETRY_SIMPLIFY_TOLERANCE_M,
    });
    const total = result.reduce((sum, leg) => sum + leg.length, 0);
    expect(total).toBeLessThanOrEqual(MAX_ROUTE_GEOMETRY_POINTS);
    for (let i = 0; i < legs.length; i++) {
      expect(result[i]!.length).toBeGreaterThanOrEqual(2);
      expect(result[i]![0]).toEqual(legs[i]![0]);
      expect(result[i]![result[i]!.length - 1]).toEqual(
        legs[i]![legs[i]!.length - 1],
      );
    }
  });

  it('tek leg aşımı → o leg bütçeye iner', () => {
    const legs = [linePoints(6000)];
    const result = simplifyRouteLegGeometries(legs, {
      maxTotalPoints: 1000,
      toleranceMeters: GEOMETRY_SIMPLIFY_TOLERANCE_M,
    });
    expect(result[0]!.length).toBeLessThanOrEqual(1000);
    expect(result[0]![0]).toEqual(legs[0]![0]);
    expect(result[0]![result[0]!.length - 1]).toEqual(
      legs[0]![legs[0]!.length - 1],
    );
  });

  it('çok sayıda min-bütçe leg: her leg en az 2 noktaya iner (uçlar)', () => {
    const legs = Array.from({ length: 26 }, () => linePoints(500));
    const result = simplifyRouteLegGeometries(legs, {
      maxTotalPoints: 5000,
      toleranceMeters: GEOMETRY_SIMPLIFY_TOLERANCE_M,
    });
    for (let i = 0; i < legs.length; i++) {
      expect(result[i]!.length).toBeGreaterThanOrEqual(2);
      expect(result[i]![0]).toEqual(legs[i]![0]);
    }
  });
});
