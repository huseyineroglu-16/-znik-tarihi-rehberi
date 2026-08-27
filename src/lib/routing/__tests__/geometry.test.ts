import { describe, expect, it } from 'vitest';
import { pointToPolylineMeters, pointToSegmentMeters } from '@/lib/routing/geometry';

/**
 * geometry.ts testleri: nokta-segment/polyline mesafe doğruluğu (bilinen
 * değerler), clamp davranışı, degenerate girdiler, index tarama kuralları.
 */

// 1° enlem ≈ 111_194.9 m (R = 6_371_008.8); lat 40'ta 1° boylam ≈ 85_173 m
const M_PER_DEG_LAT = 111_194.9;
const M_PER_DEG_LNG_AT_40 = 111_194.9 * Math.cos((40 * Math.PI) / 180);

const A = { lat: 40, lng: 29 };
const B = { lat: 40, lng: 30 }; // ~8517 m yatay segment (lat 40)

describe('pointToSegmentMeters', () => {
  it('segment üzerindeki nokta → 0', () => {
    expect(pointToSegmentMeters({ lat: 40, lng: 29.5 }, A, B)).toBeCloseTo(0, 6);
  });

  it('dik sapma: 0.01° enlem ≈ 1112 m (bilinen değer)', () => {
    const d = pointToSegmentMeters({ lat: 40.01, lng: 29.5 }, A, B);
    expect(d).toBeCloseTo(0.01 * M_PER_DEG_LAT, 0);
    expect(d).toBeGreaterThan(1100);
    expect(d).toBeLessThan(1130);
  });

  it('segment ucunu aşan nokta → endpoint clamp (0.01° boylam @lat40 ≈ 852 m)', () => {
    const d = pointToSegmentMeters({ lat: 40, lng: 30.01 }, A, B);
    expect(d).toBeCloseTo(0.01 * M_PER_DEG_LNG_AT_40, 0);
    expect(d).toBeGreaterThan(840);
    expect(d).toBeLessThan(865);
  });

  it('segment başı öncesi nokta → da endpoint clamp', () => {
    const d = pointToSegmentMeters({ lat: 40, lng: 28.99 }, A, B);
    expect(d).toBeCloseTo(0.01 * M_PER_DEG_LNG_AT_40, 0);
  });

  it('simetri: mesafe yön bağımsız', () => {
    const p = { lat: 40.02, lng: 29.6 };
    expect(pointToSegmentMeters(p, A, B)).toBeCloseTo(
      pointToSegmentMeters(p, B, A),
      6,
    );
  });

  it('degenerate segment (a === b) → nokta-nokta mesafe', () => {
    const d = pointToSegmentMeters({ lat: 40.01, lng: 29 }, A, A);
    expect(d).toBeCloseTo(0.01 * M_PER_DEG_LAT, 0);
  });
});

describe('pointToPolylineMeters', () => {
  // L şekli: (40,29) → (40,29.01) → (40.01,29.01)
  const L: { lat: number; lng: number }[] = [
    { lat: 40, lng: 29 },
    { lat: 40, lng: 29.01 },
    { lat: 40.01, lng: 29.01 },
  ];

  it('en yakın segment bulunur (segmentIndex doğru döner)', () => {
    // İkinci segmentin yanında → index 1
    const r = pointToPolylineMeters({ lat: 40.005, lng: 29.015 }, L);
    expect(r.segmentIndex).toBe(1);
    expect(r.distanceMeters).toBeCloseTo(
      0.005 * M_PER_DEG_LNG_AT_40,
      0,
    );
  });

  it('ilk segmentin yanında → index 0', () => {
    const r = pointToPolylineMeters({ lat: 40.001, lng: 29.005 }, L);
    expect(r.segmentIndex).toBe(0);
    expect(r.distanceMeters).toBeCloseTo(0.001 * M_PER_DEG_LAT, 0);
  });

  it('fromSegmentIndex: önceki segmentler taranmaz (ileri ilerleme)', () => {
    // Nokta 1. segmentin yanında ama tarama index 1'den başlıyor →
    // sonuç 2. segmente göre hesaplanır (geri dönüş YOK): ~0.005° boylam ≈ 426 m
    const p = { lat: 40.001, lng: 29.005 };
    const restricted = pointToPolylineMeters(p, L, 1);
    expect(restricted.segmentIndex).toBe(1);
    expect(restricted.distanceMeters).toBeCloseTo(0.005 * M_PER_DEG_LNG_AT_40, 0);
    // Kısıtsız tarama ilk segmenti bulurdu (~0.001° enlem ≈ 111 m) —
    // kısıtlı sonuçtan belirgin şekilde farklı
    const unrestricted = pointToPolylineMeters(p, L, 0);
    expect(unrestricted.segmentIndex).toBe(0);
    expect(unrestricted.distanceMeters).toBeCloseTo(0.001 * M_PER_DEG_LAT, 0);
    expect(unrestricted.distanceMeters).toBeLessThan(restricted.distanceMeters);
  });

  it('fromSegmentIndex clamp: aralık dışı → son segment', () => {
    const r = pointToPolylineMeters({ lat: 40.001, lng: 29.005 }, L, 99);
    expect(r.segmentIndex).toBe(1);
  });

  it('boş / tek noktalı polyline → Infinity (veri uydurma YOK)', () => {
    expect(pointToPolylineMeters(A, []).distanceMeters).toBe(
      Number.POSITIVE_INFINITY,
    );
    expect(pointToPolylineMeters(A, [A]).distanceMeters).toBe(
      Number.POSITIVE_INFINITY,
    );
  });
});
