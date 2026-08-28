import { describe, expect, it } from 'vitest';
import {
  MAX_ROUTE_STOPS,
  TRANSPORT_SPEED_KMH,
  haversineMeters,
  optimizeStopOrder,
} from '@/lib/routing/optimize';

/** İznik civarı sabit noktalar (WGS84). */
const P = {
  ayaSofya: { lat: 40.4295, lng: 29.7199 },
  yesilCami: { lat: 40.4383, lng: 29.7218 },
  nilufer: { lat: 40.4021, lng: 29.7254 },
  lefke: { lat: 40.4401, lng: 29.7196 },
  golyaka: { lat: 40.4114, lng: 29.7389 },
};

function stopsOf(entries: Array<[string, { lat: number; lng: number }]>) {
  return entries.map(([id, position]) => ({ id, position }));
}

describe('haversineMeters (spec §12.5 mesafe hesabı)', () => {
  it('aynı nokta → 0', () => {
    expect(haversineMeters(P.ayaSofya, P.ayaSofya)).toBe(0);
  });

  it('bilinen mesafe ~1.1 km Ayasofya–Yeşil Cami (±%15 tolerans)', () => {
    const d = haversineMeters(P.ayaSofya, P.yesilCami);
    expect(d).toBeGreaterThan(800);
    expect(d).toBeLessThan(1400);
  });

  it('simetrik', () => {
    expect(haversineMeters(P.nilufer, P.lefke)).toBeCloseTo(
      haversineMeters(P.lefke, P.nilufer),
      6,
    );
  });
});

describe('optimizeStopOrder (spec §8.3)', () => {
  it('happy path: sıra döner, toplam mesafe/süre tutarlı, legs = durak+1', () => {
    const result = optimizeStopOrder({
      stops: stopsOf([
        ['ayasofya', P.ayaSofya],
        ['yesil-cami', P.yesilCami],
        ['nilufer', P.nilufer],
        ['golyaka', P.golyaka],
      ]),
      start: P.lefke,
      transportMode: 'walking',
    });

    expect(result.orderedStopIds).toHaveLength(4);
    expect(new Set(result.orderedStopIds).size).toBe(4); // tüm duraklar bir kez
    // legs: start→1., 2., 3., son (end verilmedi → son durakta biter)
    expect(result.legs).toHaveLength(4);
    const sum = result.legs.reduce((acc, leg) => acc + leg.distanceMeters, 0);
    expect(result.totalDistanceMeters).toBe(sum);
    // Yürüyüş hızıyla süre/mesafe oranı tutarlı
    const speedMpm = (TRANSPORT_SPEED_KMH.walking * 1000) / 60;
    for (const leg of result.legs) {
      expect(leg.durationMin).toBe(Math.round(leg.distanceMeters / speedMpm));
    }
  });

  it('2-opt iyileştirmesi naive sıradan daha kısa yol bulur (lineer zincir)', () => {
    // Doğrusal zincir: B-A-C-D sırası verilir; optimum A-B-C-D benzeri düzendir.
    const chain = stopsOf([
      ['s3', { lat: 40.40, lng: 29.72 }],
      ['s1', { lat: 40.44, lng: 29.72 }],
      ['s4', { lat: 40.39, lng: 29.72 }],
      ['s2', { lat: 40.42, lng: 29.72 }],
    ]);
    const result = optimizeStopOrder({
      stops: chain,
      transportMode: 'car',
    });
    // En kısa yol uçtan uca monotonik sıra olmalı (kuzey→güney ya da tersi)
    const lats = result.orderedStopIds.map((id) =>
      id === 's1' ? 40.44 : id === 's2' ? 40.42 : id === 's3' ? 40.40 : 40.39,
    );
    const increasing = lats.every((v, i) => i === 0 || v >= lats[i - 1]!);
    const decreasing = lats.every((v, i) => i === 0 || v <= lats[i - 1]!);
    expect(increasing || decreasing).toBe(true);
  });

  it('sabit start/end uçları korunur', () => {
    const result = optimizeStopOrder({
      stops: stopsOf([
        ['a', P.ayaSofya],
        ['b', P.yesilCami],
        ['c', P.nilufer],
      ]),
      start: P.lefke,
      end: P.golyaka,
      transportMode: 'bike',
    });
    // İlk leg start'tan, son leg end'a olmalı (geometri uç noktaları)
    expect(result.legs[0]!.geometry![0]).toEqual(P.lefke);
    const lastLeg = result.legs[result.legs.length - 1]!;
    expect(lastLeg.geometry![1]).toEqual(P.golyaka);
  });

  it('durak sayısı < 2 → RangeError (fail-closed)', () => {
    expect(() =>
      optimizeStopOrder({
        stops: stopsOf([['a', P.ayaSofya]]),
        transportMode: 'walking',
      }),
    ).toThrow(RangeError);
  });

  it(`durak sayısı > ${MAX_ROUTE_STOPS} → RangeError (spec §8.3 sınırı)`, () => {
    const many = Array.from({ length: MAX_ROUTE_STOPS + 1 }, (_, i) => ({
      id: `s${i}`,
      position: { lat: 40 + i * 0.001, lng: 29.7 },
    }));
    expect(() =>
      optimizeStopOrder({ stops: many, transportMode: 'walking' }),
    ).toThrow(RangeError);
  });

  it('deterministik: aynı girdi aynı çıktı', () => {
    const input = {
      stops: stopsOf([
        ['a', P.ayaSofya],
        ['b', P.yesilCami],
        ['c', P.nilufer],
        ['d', P.lefke],
        ['e', P.golyaka],
      ]),
      transportMode: 'car' as const,
    };
    expect(optimizeStopOrder(input)).toEqual(optimizeStopOrder(input));
  });
});
