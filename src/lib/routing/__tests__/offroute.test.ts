import { describe, expect, it } from 'vitest';
import {
  INITIAL_OFF_ROUTE_STATE,
  OffRouteInvalidRouteError,
  evaluateOffRoute,
  OFF_ROUTE_THRESHOLD_METERS,
  type OffRouteState,
} from '@/lib/routing/offroute';
import type { LatLng } from '@/lib/providers/types';

/**
 * offroute.ts testleri: eşik altı/üstü, accuracy/speed gating, hysteresis,
 * süre bazlı tetik, cooldown, on-route sıfırlama, monoton segment ilerleme,
 * fail-closed geçersiz geometri.
 */

// lat 40 boyunca düz rota; 0.0001° enlem ≈ 11.12 m
const M_PER_00001_DEG = 11.11949;
const ROUTE: readonly LatLng[] = [
  { lat: 40, lng: 29 },
  { lat: 40, lng: 29.01 },
  { lat: 40, lng: 29.02 },
];

/** Rota çizgisinden `meters` kadar kuzeye sapmış kullanıcı konumu. */
function pos(meters: number): LatLng {
  // meters → 0.0001° birimi sayısı → derece
  return { lat: 40 + (meters / M_PER_00001_DEG) * 0.0001, lng: 29.005 };
}

const T0 = 1_700_000_000_000;

interface TestRead {
  readonly position: LatLng;
  readonly accuracyMeters: number;
  readonly speedMps?: number;
  readonly timestampMs: number;
}

function read(meters: number, timestampMs: number, extra?: {
  accuracy?: number;
  speedMps?: number;
}): TestRead {
  return {
    position: pos(meters),
    accuracyMeters: extra?.accuracy ?? 10,
    ...(extra?.speedMps !== undefined ? { speedMps: extra.speedMps } : {}),
    timestampMs,
  };
}

function evalWalking(
  read: TestRead,
  state: OffRouteState = INITIAL_OFF_ROUTE_STATE,
  route: readonly LatLng[] = ROUTE,
) {
  return evaluateOffRoute({ read, route, transportMode: 'walking', state });
}

describe('OFF_ROUTE_THRESHOLD_METERS (görev sabitleri)', () => {
  it('walking 35 / bike 45 / car 55', () => {
    expect(OFF_ROUTE_THRESHOLD_METERS).toEqual({
      walking: 35,
      bike: 45,
      car: 55,
    });
  });
});

describe('evaluateOffRoute — eşik kararları', () => {
  it('eşik altı (22m, walking 35) → on-route, sayaç sıfır kalır', () => {
    const r = evalWalking(read(22, T0));
    expect(r.offRoute).toBe(false);
    expect(r.readingIgnored).toBe(false);
    expect(r.state.breachCount).toBe(0);
    expect(r.distanceMeters).not.toBeNull();
    expect(r.distanceMeters!).toBeGreaterThan(21);
    expect(r.distanceMeters!).toBeLessThan(23);
  });

  it('eşik üstü tek breach → tetiklenmez (hysteresis başlangıcı)', () => {
    const r = evalWalking(read(50, T0));
    expect(r.offRoute).toBe(false);
    expect(r.state.breachCount).toBe(1);
    expect(r.state.firstBreachAtMs).toBe(T0);
  });

  it('2 ardışık breach → hâlâ tetiklenmez (hysteresis)', () => {
    const first = evalWalking(read(50, T0));
    const second = evalWalking(read(50, T0 + 3000), first.state);
    expect(second.offRoute).toBe(false);
    expect(second.state.breachCount).toBe(2);
  });

  it('3 ardışık breach → offRoute=true', () => {
    const s1 = evalWalking(read(50, T0)).state;
    const s2 = evalWalking(read(50, T0 + 3000), s1).state;
    const third = evalWalking(read(50, T0 + 6000), s2);
    expect(third.offRoute).toBe(true);
    expect(third.state.breachCount).toBe(3);
  });

  it('tek breach ≥10s → offRoute=true (süre bazlı tetik)', () => {
    const s1 = evalWalking(read(50, T0)).state;
    // 11sn sonraki ikinci breach okuması: count=2 ama süre ≥10s → tetik
    const r = evalWalking(read(50, T0 + 11_000), s1);
    expect(r.offRoute).toBe(true);
  });

  it('9sn sonraki ikinci breach → süre henüz tetiklemez', () => {
    const s1 = evalWalking(read(50, T0)).state;
    const r = evalWalking(read(50, T0 + 9_000), s1);
    expect(r.offRoute).toBe(false);
    expect(r.state.breachCount).toBe(2);
  });

  it('on-route okuma → sayaç sıfırlanır (2 breach sonra)', () => {
    const s1 = evalWalking(read(50, T0)).state;
    const s2 = evalWalking(read(50, T0 + 3000), s1).state;
    const onRoute = evalWalking(read(20, T0 + 5000), s2);
    expect(onRoute.offRoute).toBe(false);
    expect(onRoute.state.breachCount).toBe(0);
    expect(onRoute.state.firstBreachAtMs).toBeNull();
    // Sıfırdan 2 yeni breach yine tetiklemez
    const b1 = evalWalking(read(50, T0 + 7000), onRoute.state).state;
    const b2 = evalWalking(read(50, T0 + 8000), b1);
    expect(b2.offRoute).toBe(false);
  });
});

describe('evaluateOffRoute — accuracy gating', () => {
  it('accuracy > eşik → okuma yok sayılır (durum aynen korunur)', () => {
    const before = evalWalking(read(22, T0)).state;
    const r = evalWalking(read(50, T0 + 1000, { accuracy: 40 }), before);
    expect(r.readingIgnored).toBe(true);
    expect(r.offRoute).toBe(false);
    expect(r.distanceMeters).toBeNull();
    expect(r.state).toBe(before); // aynı referans — mutasyon yok
  });

  it('accuracy === eşik → okuma geçerli (sınır dahil)', () => {
    const r = evalWalking(read(50, T0, { accuracy: 35 }));
    expect(r.readingIgnored).toBe(false);
    expect(r.state.breachCount).toBe(1);
  });

  it('accuracy NaN → yok sayılır (fail-closed)', () => {
    const r = evalWalking(read(50, T0, { accuracy: Number.NaN }));
    expect(r.readingIgnored).toBe(true);
  });
});

describe('evaluateOffRoute — speed gating', () => {
  it('speed < 0.5 iken breach SAYILMAZ (duraklayan kullanıcı)', () => {
    const s1 = evalWalking(read(50, T0)).state;
    const r = evalWalking(read(50, T0 + 3000, { speedMps: 0.3 }), s1);
    expect(r.offRoute).toBe(false);
    expect(r.state.breachCount).toBe(1); // artmadı
    expect(r.state.firstBreachAtMs).toBe(T0); // korundu
  });

  it('düşük hızlı ON-ROUTE okuma → sayaç sıfırlanır', () => {
    const s1 = evalWalking(read(50, T0)).state;
    const s2 = evalWalking(read(50, T0 + 3000), s1).state;
    const r = evalWalking(read(20, T0 + 5000, { speedMps: 0 }), s2);
    expect(r.offRoute).toBe(false);
    expect(r.state.breachCount).toBe(0);
  });

  it('speed 0.5 sınırı → breach sayılır (sınır dahil değil)', () => {
    const r = evalWalking(read(50, T0, { speedMps: 0.5 }));
    expect(r.state.breachCount).toBe(1);
  });

  it('speed tanımsız (undefined) → breach normal sayılır', () => {
    const r = evalWalking(read(50, T0));
    expect(r.state.breachCount).toBe(1);
  });
});

describe('evaluateOffRoute — reroute cooldown', () => {
  it('cooldown içinde offRoute tetiklenmez (sayaç birikir)', () => {
    const rerouted: OffRouteState = { ...INITIAL_OFF_ROUTE_STATE, lastRerouteAtMs: T0 };
    const s1 = evalWalking(read(50, T0 + 1000), rerouted).state;
    const s2 = evalWalking(read(50, T0 + 5000), s1).state;
    const s3 = evalWalking(read(50, T0 + 9000), s2);
    expect(s3.state.breachCount).toBe(3);
    expect(s3.offRoute).toBe(false); // 15sn dolmadan bastırılır
  });

  it('cooldown dolduktan sonraki breach → tetiklenir', () => {
    const rerouted: OffRouteState = { ...INITIAL_OFF_ROUTE_STATE, lastRerouteAtMs: T0 };
    const s1 = evalWalking(read(50, T0 + 1000), rerouted).state;
    const s2 = evalWalking(read(50, T0 + 5000), s1).state;
    const r = evalWalking(read(50, T0 + 16_000), s2);
    expect(r.offRoute).toBe(true);
  });

  it('on-route okuma cooldown sırasında da sayacı sıfırlar', () => {
    const rerouted: OffRouteState = { ...INITIAL_OFF_ROUTE_STATE, lastRerouteAtMs: T0 };
    const s1 = evalWalking(read(50, T0 + 1000), rerouted).state;
    const r = evalWalking(read(20, T0 + 5000), s1);
    expect(r.state.breachCount).toBe(0);
    expect(r.offRoute).toBe(false);
  });
});

describe('evaluateOffRoute — transportMode eşikleri', () => {
  it('40m: walking breach, bike on-route', () => {
    const w = evaluateOffRoute({
      read: read(40, T0),
      route: ROUTE,
      transportMode: 'walking',
      state: INITIAL_OFF_ROUTE_STATE,
    });
    expect(w.state.breachCount).toBe(1);
    const b = evaluateOffRoute({
      read: read(40, T0),
      route: ROUTE,
      transportMode: 'bike',
      state: INITIAL_OFF_ROUTE_STATE,
    });
    expect(b.state.breachCount).toBe(0);
  });

  it('50m: bike breach, car on-route', () => {
    const b = evaluateOffRoute({
      read: read(50, T0),
      route: ROUTE,
      transportMode: 'bike',
      state: INITIAL_OFF_ROUTE_STATE,
    });
    expect(b.state.breachCount).toBe(1);
    const c = evaluateOffRoute({
      read: read(50, T0),
      route: ROUTE,
      transportMode: 'car',
      state: INITIAL_OFF_ROUTE_STATE,
    });
    expect(c.state.breachCount).toBe(0);
  });
});

describe('evaluateOffRoute — rota ilerlemesi (monoton index)', () => {
  it('yakın segment indexi ilerler', () => {
    // İkinci segment (lng 29.01→29.02) yakınına geç
    const r = evaluateOffRoute({
      read: {
        position: { lat: 40.001, lng: 29.015 },
        accuracyMeters: 10,
        timestampMs: T0,
      },
      route: ROUTE,
      transportMode: 'walking',
      state: INITIAL_OFF_ROUTE_STATE,
    });
    expect(r.state.segmentIndex).toBe(1);
  });

  it('geriye dönüş YOK: index monoton artar (Math.max)', () => {
    const advanced: OffRouteState = { ...INITIAL_OFF_ROUTE_STATE, segmentIndex: 1 };
    // Kullanıcı ilk segmente dönmüş olsa bile index 1'den geri gitmez;
    // mesafe yalnız kalan segmentlerden hesaplanır (~440m breach, tek başına tetiklemez)
    const r = evaluateOffRoute({
      read: {
        position: { lat: 40.001, lng: 29.005 },
        accuracyMeters: 10,
        timestampMs: T0,
      },
      route: ROUTE,
      transportMode: 'walking',
      state: advanced,
    });
    expect(r.state.segmentIndex).toBe(1);
    expect(r.offRoute).toBe(false); // 11.1m ≤ 35m — s1'e göre on-route kalır
  });
});

describe('evaluateOffRoute — fail-closed geçersiz geometri', () => {
  it('<2 noktalı rota → OffRouteInvalidRouteError', () => {
    expect(() =>
      evaluateOffRoute({
        read: read(20, T0),
        route: [],
        transportMode: 'walking',
        state: INITIAL_OFF_ROUTE_STATE,
      }),
    ).toThrow(OffRouteInvalidRouteError);
    expect(() =>
      evaluateOffRoute({
        read: read(20, T0),
        route: [{ lat: 40, lng: 29 }],
        transportMode: 'walking',
        state: INITIAL_OFF_ROUTE_STATE,
      }),
    ).toThrow(OffRouteInvalidRouteError);
  });
});
