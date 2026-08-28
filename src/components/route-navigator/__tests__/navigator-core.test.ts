import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createRouteNavigatorController,
  INITIAL_NAVIGATOR_STATE,
  OptimizeInvalidResponseError,
  OptimizeServiceError,
  OptimizeTransportError,
  OPTIMIZE_TIMEOUT_MS,
  parseOptimizeResponse,
  parseSafeErrorMessage,
  routeBounds,
  type NavigatorDeps,
  type NavigatorStop,
  type ParsedOptimizeResponse,
  type RouteNavigatorState,
} from '@/components/route-navigator/navigator-core';
import type {
  GeolocationUpdate,
  LatLng,
  Unsubscribe,
} from '@/lib/providers/types';

/**
 * RouteNavigator davranış çekirdeği (spec §8.3 canlı navigasyon).
 * Kabul kriterleri: mount optimize, hata zarfları (routing/offline/bozuk
 * yanıt), GPS reddi (statik rota), throttle (~1Hz), approximate modu,
 * sapma → kalan duraklarla AYNI transportMode ile reroute, on-route iken
 * gereksiz reroute YOK, cooldown, reroute hatası → mevcut rota korunur.
 */

// 1° enlem ≈ 111 km → 0.001° ≈ 111 m (yürüme eşiği 35 m üstünde breach).
const START: LatLng = { lat: 40.439, lng: 29.72 };
const STOPS: readonly NavigatorStop[] = [
  { id: 's1', name: 'Durak 1', lat: 40.44, lng: 29.72 },
  { id: 's2', name: 'Durak 2', lat: 40.441, lng: 29.72 },
  { id: 's3', name: 'Durak 3', lat: 40.442, lng: 29.72 },
  { id: 's4', name: 'Durak 4', lat: 40.443, lng: 29.72 },
];

/** Kanonik yanıt fixturesi: legs = durak (end verilmezse rota son durakta biter). */
function okResponse(
  orderedStopIds: readonly string[],
  from: LatLng,
): ParsedOptimizeResponse {
  const points: LatLng[] = [from];
  for (const id of orderedStopIds) {
    const stop = STOPS.find((s) => s.id === id)!;
    points.push({ lat: stop.lat, lng: stop.lng });
  }
  // end verilmedi → son durakta biter (spurious leg YOK)
  const legs = points.slice(0, -1).map((a, i) => ({
    distanceMeters: 111,
    durationMin: 1,
    // Kopya noktalar: fixture'ı sonradan bozan testler sabitleri KİRLETMESİN.
    geometry: [{ ...a }, { ...points[i + 1]! }],
  }));
  return {
    orderedStopIds,
    legs,
    totalDistanceMeters: 111 * legs.length,
    totalDurationMin: legs.length,
    approximate: false,
  };
}

function read(
  position: LatLng,
  timestampMs: number,
  extra: { headingDeg?: number; speedMps?: number } = {},
): GeolocationUpdate {
  return {
    ok: true,
    data: {
      position,
      accuracyMeters: 10,
      timestampMs,
      ...(extra.headingDeg !== undefined ? { headingDeg: extra.headingDeg } : {}),
      ...(extra.speedMps !== undefined ? { speedMps: extra.speedMps } : {}),
    },
  };
}

/** Hareketli kullanıcı breach okuması (rota üstü değil, hız ≥ 0.5). */
function breachRead(timestampMs: number, lat: number): GeolocationUpdate {
  return read({ lat, lng: 29.721 }, timestampMs, { speedMps: 1.2 });
}

interface Harness {
  optimize: ReturnType<typeof vi.fn>;
  watch: ReturnType<typeof vi.fn>;
  unsub: ReturnType<typeof vi.fn>;
  update: (update: GeolocationUpdate) => void;
  controller: ReturnType<typeof createRouteNavigatorController>;
}

function createHarness(overrides?: {
  approximate?: boolean;
  transportMode?: 'walking' | 'car' | 'bike';
  stops?: readonly NavigatorStop[];
  /** undefined (açıkça) → start'sız konfigürasyon (server: start = stops[0]). */
  start?: LatLng;
}): Harness {
  const optimize = vi.fn();
  const unsub = vi.fn();
  let push: ((update: GeolocationUpdate) => void) | null = null;
  const watch = vi.fn(async (onUpdate: (u: GeolocationUpdate) => void) => {
    push = onUpdate;
    return unsub as unknown as Unsubscribe;
  });
  const deps: NavigatorDeps = {
    optimize: optimize as unknown as NavigatorDeps['optimize'],
    watch: watch as unknown as NavigatorDeps['watch'],
  };
  const controller = createRouteNavigatorController(
    {
      stops: overrides?.stops ?? STOPS,
      // Açıkça `start: undefined` verilirse start'sız akış test edilir.
      ...(overrides && 'start' in overrides
        ? { start: overrides.start }
        : { start: START }),
      transportMode: overrides?.transportMode ?? 'walking',
      approximate: overrides?.approximate ?? false,
    },
    deps,
  );
  return {
    optimize,
    watch,
    unsub,
    update: (u) => push?.(u),
    controller,
  };
}

/** Mikro görev kuyruğunu boşaltır (mock promise zincirleri tamamlansın). */
async function flush(): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('yanıt ayrıştırma (savunma katmanı — §8.2 fail-closed)', () => {
  it('POZİTİF: geçerli zarf ayrıştırılır (legs = durak sayısı, end yok)', () => {
    const parsed = parseOptimizeResponse(okResponse(['s1', 's2'], START));
    expect(parsed).not.toBeNull();
    expect(parsed!.orderedStopIds).toEqual(['s1', 's2']);
    expect(parsed!.legs).toHaveLength(2); // 2 durak, end yok → 2 leg
    expect(parsed!.approximate).toBe(false);
  });

  it('NEGATİF: bozuk şemalar REDDEDİLİR (null)', () => {
    expect(parseOptimizeResponse(null)).toBeNull();
    expect(parseOptimizeResponse({})).toBeNull();
    // legs sayısı durak sayısı olmalı (end yok)
    expect(
      parseOptimizeResponse({ ...okResponse(['s1', 's2'], START), legs: [] }),
    ).toBeNull();
    // NaN/arıza dışı koordinat
    const bad = okResponse(['s1', 's2'], START);
    (bad.legs[0]!.geometry[0] as { lat: number }).lat = 91;
    expect(parseOptimizeResponse(bad)).toBeNull();
    // approximate boolean değil
    expect(
      parseOptimizeResponse({
        ...okResponse(['s1', 's2'], START),
        approximate: 'yes',
      }),
    ).toBeNull();
    // id pattern dışı
    expect(
      parseOptimizeResponse({
        ...okResponse(['s1'], START),
        orderedStopIds: ['bad id!'],
      }),
    ).toBeNull();
  });

  it('hata zarfından güvenli mesaj alınır; bozuk zarf → null', () => {
    expect(
      parseSafeErrorMessage({ error: { code: 'X', message: 'Rota servisi kullanılamıyor.' } }),
    ).toBe('Rota servisi kullanılamıyor.');
    expect(parseSafeErrorMessage(null)).toBeNull();
    expect(parseSafeErrorMessage({ error: null })).toBeNull();
  });
});

describe('mount + başarı akışı', () => {
  it('POZİTİF: mount → optimize (tüm duraklar, start, transportMode) → ready', async () => {
    const h = createHarness();
    h.optimize.mockResolvedValue(okResponse(['s1', 's2', 's3', 's4'], START));

    h.controller.mount();
    expect(h.controller.getState().status).toBe('loading');
    await flush();

    expect(h.optimize).toHaveBeenCalledTimes(1);
    expect(h.optimize).toHaveBeenCalledWith({
      stops: STOPS.map((s) => ({ id: s.id, lat: s.lat, lng: s.lng })),
      start: START,
      transportMode: 'walking',
    });

    const state = h.controller.getState();
    expect(state.status).toBe('ready');
    expect(state.plan!.orderedStops.map((s) => s.id)).toEqual(['s1', 's2', 's3', 's4']);
    // Birleşik geometri: start + 4 durak = 5 vertex (end yok → spurious leg YOK)
    expect(state.plan!.routeLinePoints).toHaveLength(5);
    expect(state.remainingStops).toHaveLength(4);
    expect(state.remainingDistanceMeters).toBe(state.plan!.totalDistanceMeters);
    expect(state.passedCount).toBe(0);
  });

  it('POZİTİF: mount idempotent — ikinci mount ek çağrı yapmaz', async () => {
    const h = createHarness();
    h.optimize.mockResolvedValue(okResponse(['s1', 's2'], START));
    h.controller.mount();
    h.controller.mount();
    await flush();
    expect(h.optimize).toHaveBeenCalledTimes(1);
  });
});

describe('start opsiyonelliği (server semantiği: start = ilk sıralı durak)', () => {
  /**
   * GPS reddi/timeout/desteklenmeyen cihaz → start YOK. Server optimizeStopOrder
   * `input.start ?? stops[0]` ile çalışır; client akışı BLOKLANMAZ.
   */
  it('POZİTİF: start YOK → optimize gövdesinde start alanı YOK; rota hazır', async () => {
    const h = createHarness({ start: undefined });
    // Server semantiği: ilk leg stops[0]'dan başlar (fixture: s1 = 40.44).
    h.optimize.mockResolvedValue(
      okResponse(['s1', 's2', 's3', 's4'], { lat: 40.44, lng: 29.72 }),
    );

    h.controller.mount();
    await flush();

    expect(h.optimize).toHaveBeenCalledTimes(1);
    const body = h.optimize.mock.calls[0]![0] as Record<string, unknown>;
    expect(body).not.toHaveProperty('start');
    expect(body['stops']).toEqual(
      STOPS.map((s) => ({ id: s.id, lat: s.lat, lng: s.lng })),
    );
    expect(body['transportMode']).toBe('walking');

    const state = h.controller.getState();
    expect(state.status).toBe('ready');
    expect(state.plan!.orderedStops.map((s) => s.id)).toEqual([
      's1',
      's2',
      's3',
      's4',
    ]);
    // Birleşik geometri: [s1, s1, s2, s3, s4] = 5 vertex (end yok; ilk leg start=s1 dejenere)
    expect(state.plan!.routeLinePoints).toHaveLength(5);
  });

  it('POZİTİF: start VAR → gövdede start koordinatı taşınır (mevcut akış korunur)', async () => {
    const h = createHarness();
    h.optimize.mockResolvedValue(okResponse(['s1', 's2'], START));
    h.controller.mount();
    await flush();
    const body = h.optimize.mock.calls[0]![0] as Record<string, unknown>;
    expect(body['start']).toEqual(START);
  });
});

describe('routeBounds (saf bbox yardımcısı — önizleme fitBounds)', () => {
  const PLAN: RouteNavigatorState['plan'] = {
    orderedStops: STOPS,
    totalDistanceMeters: 555,
    totalDurationMin: 5,
    approximate: false,
    routeLinePoints: [
      { lat: 40.44, lng: 29.72 },
      { lat: 40.441, lng: 29.721 },
      { lat: 40.443, lng: 29.719 },
    ],
  };

  it('POZİTİF: geometri → kapsayan BBox', () => {
    expect(routeBounds(PLAN)).toEqual({
      west: 29.719,
      south: 40.44,
      east: 29.721,
      north: 40.443,
    });
  });

  it('POZİTİF: start VERİLDİYSE bbox’a dahil edilir', () => {
    expect(routeBounds(PLAN, { lat: 40.439, lng: 29.718 })).toEqual({
      west: 29.718,
      south: 40.439,
      east: 29.721,
      north: 40.443,
    });
  });

  it('NEGATİF: plan yok + start yok → null (dejenere bbox YOK)', () => {
    expect(routeBounds(null)).toBeNull();
    expect(routeBounds(null, undefined)).toBeNull();
  });

  it('NEGATİF: <2 geçerli nokta → null; geçersiz koordinatlar ATLANIR', () => {
    expect(
      routeBounds({ ...PLAN, routeLinePoints: [{ lat: 40.44, lng: 29.72 }] }),
    ).toBeNull();
    // Tek geçerli nokta + start → toplam 2 geçerli nokta → bbox VAR
    expect(
      routeBounds(
        { ...PLAN, routeLinePoints: [{ lat: 40.44, lng: 29.72 }] },
        { lat: 40.45, lng: 29.73 },
      ),
    ).toEqual({ west: 29.72, south: 40.44, east: 29.73, north: 40.45 });
    // WGS84 aralık dışı / NaN noktalar atlanır (fail-closed)
    expect(
      routeBounds({
        ...PLAN,
        routeLinePoints: [
          { lat: 91, lng: 29.72 },
          { lat: Number.NaN, lng: 29.72 },
          { lat: 40.44, lng: 29.72 },
          { lat: 40.441, lng: 29.721 },
        ],
      }),
    ).toEqual({ west: 29.72, south: 40.44, east: 29.721, north: 40.441 });
  });
});

describe('hata zarfları ve yeniden deneme', () => {
  it('NEGATİF: HTTP hata zarfı → routing hatası + server güvenli mesajı; retry düzeltir', async () => {
    const h = createHarness();
    h.optimize.mockRejectedValueOnce(
      new OptimizeServiceError('Rota servisi şu anda kullanılamıyor.'),
    );
    h.controller.mount();
    await flush();

    const errorState = h.controller.getState();
    expect(errorState.status).toBe('error');
    expect(errorState.error).toEqual({
      kind: 'routing',
      message: 'Rota servisi şu anda kullanılamıyor.',
    });

    h.optimize.mockResolvedValueOnce(okResponse(['s1', 's2'], START));
    h.controller.retry();
    await flush();
    expect(h.controller.getState().status).toBe('ready');
    expect(h.optimize).toHaveBeenCalledTimes(2);
  });

  it('NEGATİF: fetch hatası (offline) → ayrı offline zarfı', async () => {
    const h = createHarness();
    h.optimize.mockRejectedValue(new OptimizeTransportError());
    h.controller.mount();
    await flush();
    expect(h.controller.getState().error).toEqual({ kind: 'offline' });
  });

  it('NEGATİF: bozuk yanıt şeması → güvenli generic routing hatası', async () => {
    const h = createHarness();
    h.optimize.mockRejectedValue(new OptimizeInvalidResponseError());
    h.controller.mount();
    await flush();
    expect(h.controller.getState().error).toEqual({ kind: 'routing', message: null });
  });
});

describe('canlı konum + izin reddi (foreground, §16.2)', () => {
  it('POZİTİF: start → watch kurulur; konum okuması marker verisini günceller', async () => {
    const h = createHarness();
    h.optimize.mockResolvedValue(okResponse(['s1', 's2', 's3', 's4'], START));
    h.controller.mount();
    await flush();
    h.controller.start();
    await flush();
    expect(h.watch).toHaveBeenCalledTimes(1);

    h.update(read(START, 0, { headingDeg: 90, speedMps: 1 }));
    const state = h.controller.getState();
    expect(state.userLocation).not.toBeNull();
    expect(state.userLocation!.position).toEqual(START);
    expect(state.userLocation!.headingDeg).toBe(90);
    expect(state.gps).toBe('active');
    h.controller.destroy();
  });

  it('NEGATİF: izin reddi → açık hata durumu, takip durur, rota STATİK kalır', async () => {
    const h = createHarness();
    h.optimize.mockResolvedValue(okResponse(['s1', 's2', 's3', 's4'], START));
    h.controller.mount();
    await flush();
    h.controller.start();
    await flush();

    h.update({ ok: false, code: 'permission_denied' });
    const state = h.controller.getState();
    expect(state.gps).toBe('denied');
    expect(state.navigation).toBe('stopped');
    // Rota yerinde kalır (çökmez, silinmez)
    expect(state.plan).not.toBeNull();
    expect(h.unsub).toHaveBeenCalledTimes(1);
    h.controller.destroy();
  });

  it('NEGATİF: unsupported → takip durur; position_unavailable → izle sürer', async () => {
    const h = createHarness();
    h.optimize.mockResolvedValue(okResponse(['s1', 's2'], START));
    h.controller.mount();
    await flush();
    h.controller.start();
    await flush();

    h.update({ ok: false, code: 'position_unavailable' });
    expect(h.controller.getState().gps).toBe('unavailable');
    expect(h.controller.getState().navigation).toBe('active');
    expect(h.unsub).not.toHaveBeenCalled();

    h.update({ ok: false, code: 'unsupported' });
    expect(h.controller.getState().gps).toBe('unsupported');
    expect(h.controller.getState().navigation).toBe('stopped');
    h.controller.destroy();
  });

  it('POZİTİF: stop → watch kapanır, durduruldu durumuna geçer', async () => {
    const h = createHarness();
    h.optimize.mockResolvedValue(okResponse(['s1', 's2'], START));
    h.controller.mount();
    await flush();
    h.controller.start();
    await flush();
    h.controller.stop();
    expect(h.unsub).toHaveBeenCalledTimes(1);
    expect(h.controller.getState().navigation).toBe('stopped');
    h.controller.destroy();
  });
});

describe('throttle (~1Hz üstü güncellemeler bastırılır)', () => {
  it('POZİTİF: leading kabul + trailing edge; 1sn içindeki ikinci okuma ertelenir', async () => {
    const h = createHarness();
    h.optimize.mockResolvedValue(okResponse(['s1', 's2', 's3', 's4'], START));
    h.controller.mount();
    await flush();
    h.controller.start();
    await flush();

    const first = { lat: 40.4391, lng: 29.72 };
    const second = { lat: 40.4392, lng: 29.72 };
    h.update(read(first, 0, { speedMps: 1 }));
    expect(h.controller.getState().userLocation!.position).toEqual(first);

    h.update(read(second, 300, { speedMps: 1 }));
    // Henüz kabul edilmedi (throttle)
    expect(h.controller.getState().userLocation!.position).toEqual(first);

    await vi.advanceTimersByTimeAsync(700);
    expect(h.controller.getState().userLocation!.position).toEqual(second);
    h.controller.destroy();
  });

  it('POZİTİF: 1sn aralıklı okumalar doğrudan kabul edilir (gereksiz gecikme yok)', async () => {
    const h = createHarness();
    h.optimize.mockResolvedValue(okResponse(['s1', 's2', 's3', 's4'], START));
    h.controller.mount();
    await flush();
    h.controller.start();
    await flush();

    h.update(read({ lat: 40.4391, lng: 29.72 }, 0, { speedMps: 1 }));
    h.update(read({ lat: 40.44, lng: 29.72 }, 1000, { speedMps: 1 }));
    expect(h.controller.getState().userLocation!.position).toEqual({ lat: 40.44, lng: 29.72 });
    h.controller.destroy();
  });
});

describe('sapma (off-route) → reroute akışı (offroute.ts çekirdek kuralları)', () => {
  /**
   * Hazır senaryo: rota START→s1→s2→s3→s4 (walking, eşik 35m) + aktif
   * navigasyon. optimize mock'u kalıcı geçerli yanıt döner; testler
   * mockResolvedValueOnce/mockRejectedValueOnce ile 2. çağrıyı (reroute)
   * hedefli olarak kontrol eder.
   */
  async function setupNavigating(): Promise<Harness> {
    const h = createHarness();
    h.optimize.mockImplementation(async () =>
      okResponse(['s1', 's2', 's3', 's4'], START),
    );
    h.controller.mount();
    await flush();
    h.controller.start();
    await flush();
    return h;
  }

  it('POZİTİF: on-route ilerleme → optimize tekrar ÇAĞRILMAZ; geçilen duraklar işaretlenir', async () => {
    const h = await setupNavigating();

    // start → s1 → s2 boyunca ilerle (rota tam üstünde)
    h.update(read(START, 0, { speedMps: 1 }));
    h.update(read({ lat: 40.44, lng: 29.72 }, 1000, { speedMps: 1 }));
    h.update(read({ lat: 40.441, lng: 29.72 }, 2000, { speedMps: 1 }));
    await flush();

    // s1 geçildi (passedCount 1), kalan mesafe küçüldü
    const state = h.controller.getState();
    expect(state.passedCount).toBeGreaterThanOrEqual(1);
    expect(state.remainingStops.map((s) => s.id)).not.toContain('s1');
    expect(state.remainingDistanceMeters!).toBeLessThan(
      state.plan!.totalDistanceMeters,
    );
    // On-route iken yeniden optimize YOK
    expect(h.optimize).toHaveBeenCalledTimes(1);
    h.controller.destroy();
  });

  it('POZİTİF: 3 ardışık breach → KALAN duraklarla (geçilenler hariç) AYNI transportMode ile reroute', async () => {
    const h = await setupNavigating();
    const offPosition = { lat: 40.4405, lng: 29.721 }; // s1–s2 ortası, ~84m sapma
    h.optimize.mockResolvedValueOnce(okResponse(['s3', 's2', 's4'], offPosition));

    // Önce s2'ye kadar ilerle (s1 geçilir)
    h.update(read(START, 0, { speedMps: 1 }));
    h.update(read({ lat: 40.44, lng: 29.72 }, 1000, { speedMps: 1 }));
    h.update(read({ lat: 40.441, lng: 29.72 }, 2000, { speedMps: 1 }));

    // Rota DIŞINA çık (84m > 35m, hareketli, accuracy 10m) — 3 ardışık breach
    h.update(breachRead(3000, 40.4405));
    h.update(breachRead(4000, 40.4405));
    h.update(breachRead(5000, 40.4405));
    await flush();

    expect(h.optimize).toHaveBeenCalledTimes(2);
    const rerouteBody = h.optimize.mock.calls[1]![0] as {
      stops: { id: string }[];
      start: LatLng;
      transportMode: string;
    };
    expect(rerouteBody.stops.map((s) => s.id)).toEqual(['s2', 's3', 's4']);
    expect(rerouteBody.start).toEqual(offPosition);
    expect(rerouteBody.transportMode).toBe('walking');

    // Reroute sonucu → yeni rota çizgisi (yeni geometri) uygulanır
    await flush();
    const state = h.controller.getState();
    expect(state.rerouting).toBe(false);
    expect(state.plan!.routeLinePoints[0]).toEqual(offPosition);
    expect(state.plan!.orderedStops.map((s) => s.id)).toEqual(['s3', 's2', 's4']);
    h.controller.destroy();
  });

  it('POZİTİF: cooldown — reroute sonrası 15sn içinde yeni tetik YOK, sonrasında tetik VAR', async () => {
    const h = await setupNavigating();

    h.update(read(START, 0, { speedMps: 1 }));
    h.update(read({ lat: 40.44, lng: 29.72 }, 1000, { speedMps: 1 }));
    h.update(read({ lat: 40.441, lng: 29.72 }, 2000, { speedMps: 1 }));
    h.update(breachRead(3000, 40.4405));
    h.update(breachRead(4000, 40.4405));
    h.update(breachRead(5000, 40.4405));
    await flush();
    expect(h.optimize).toHaveBeenCalledTimes(2);
    await flush(); // 2. optimize çözüldü → cooldown (lastRerouteAtMs = 5000)

    // Yeni rotadan uzaklaşmaya devam (breach'ler birikir; konumlar s2–s3
    // segmenti bölgesinde kalır → kalan durak ≥2, reroute mümkün) — cooldown
    // içinde tetik BASTIRILIR (offroute.ts REROUTE_COOLDOWN_MS = 15sn).
    h.update(breachRead(6000, 40.4412));
    h.update(breachRead(7000, 40.4414));
    h.update(breachRead(8000, 40.4416));
    await flush();
    expect(h.optimize).toHaveBeenCalledTimes(2);

    // Cooldown dolduktan (5000 + 15000) sonra sayaç zaten ≥3 → ilk breach
    // tetikler.
    h.update(breachRead(20000, 40.4418));
    await flush();
    expect(h.optimize).toHaveBeenCalledTimes(3);
    h.controller.destroy();
  });

  it('NEGATİF: 2 breach tek başına tetiklemez (hysteresis)', async () => {
    const h = await setupNavigating();
    h.update(read(START, 0, { speedMps: 1 }));
    h.update(breachRead(1000, 40.4395));
    h.update(breachRead(2000, 40.4395));
    await flush();
    expect(h.optimize).toHaveBeenCalledTimes(1);
    h.controller.destroy();
  });

  it('NEGATİF: reroute hatası → mevcut rota KORUNUR, hata iletilir, istek fırtınası yok', async () => {
    const h = await setupNavigating();
    h.optimize.mockRejectedValueOnce(new OptimizeServiceError(null));

    h.update(read(START, 0, { speedMps: 1 }));
    h.update(read({ lat: 40.44, lng: 29.72 }, 1000, { speedMps: 1 }));
    h.update(read({ lat: 40.441, lng: 29.72 }, 2000, { speedMps: 1 }));
    const pointsBefore = h.controller.getState().plan!.routeLinePoints;

    h.update(breachRead(3000, 40.4405));
    h.update(breachRead(4000, 40.4405));
    h.update(breachRead(5000, 40.4405));
    await flush();

    const state = h.controller.getState();
    expect(state.rerouting).toBe(false);
    expect(state.rerouteError).toBe('routing');
    expect(state.plan).not.toBeNull();
    expect(state.plan!.routeLinePoints).toEqual(pointsBefore);

    // Cooldown içinde tekrar deneme YOK (5000+15000'e kadar)
    h.update(breachRead(6000, 40.4412));
    h.update(breachRead(7000, 40.4414));
    await flush();
    expect(h.optimize).toHaveBeenCalledTimes(2);
    h.controller.destroy();
  });
});

describe('approximate (local provider) modu', () => {
  it('POZİTİF: sapma olsa da reroute YOK; konum markerı yine güncellenir', async () => {
    const h = createHarness({ approximate: true });
    h.optimize.mockResolvedValue(okResponse(['s1', 's2', 's3', 's4'], START));
    h.controller.mount();
    await flush();

    h.controller.start();
    await flush();
    // Rota dışında, hareketli okumalar — canlı navigasyon KAPALI:
    h.update(breachRead(0, 40.45));
    h.update(breachRead(1000, 40.4501));
    h.update(breachRead(2000, 40.4502));
    h.update(breachRead(3000, 40.4503));
    await flush();

    // Yalnız başlangıç optimizasyonu çağrıldı
    expect(h.optimize).toHaveBeenCalledTimes(1);
    // Konum markerı YİNE gösterilir
    expect(h.controller.getState().userLocation!.position).toEqual({
      lat: 40.4503,
      lng: 29.721,
    });
    h.controller.destroy();
  });
});

describe('yaşam döngüsü güvenliği', () => {
  it('NEGATİF: destroy sonrası geç çözülen yanıt durumu DEĞİŞTİRMEZ', async () => {
    const h = createHarness();
    let resolveOptimize: (value: ParsedOptimizeResponse) => void = () => undefined;
    h.optimize.mockReturnValue(
      new Promise<ParsedOptimizeResponse>((resolve) => {
        resolveOptimize = resolve;
      }),
    );
    h.controller.mount();
    h.controller.destroy();
    resolveOptimize(okResponse(['s1', 's2'], START));
    await flush();
    // Destroy sonrası state loading'de donar; ready'a DÖNÜŞMEZ.
    expect(h.controller.getState().status).toBe('loading');
  });

  it('POZİTİF: başlangıç durumu — loading, navigation idle, konum yok', () => {
    const h = createHarness();
    expect(h.controller.getState()).toEqual(INITIAL_NAVIGATOR_STATE);
  });
});

describe('StrictMode remount (React dev: mount → destroy → mount, aynı kontrolör)', () => {
  /**
   * next.config.ts'te reactStrictMode: true → dev modunda React effect'i
   * mount → cleanup(destroy) → mount dizisiyle çalıştırır. Kalıcı
   * "destroyed" zehirlemesi ikinci mount'un optimize çağrısını engeller ve
   * "Rota hesaplanıyor…" SONSUZ loading üretir (API düzgün 503 dönsen bile
   * hata ekranı çıkmaz). Regresyon: yeniden mount yeni yaşam döngüsüdür.
   */
  it('REGRESYON POZİTİF: destroy sonrası yeniden mount optimize’u YENİDEN başlatır → ready', async () => {
    const h = createHarness();
    h.optimize.mockResolvedValue(okResponse(['s1', 's2'], START));

    h.controller.mount();
    h.controller.destroy(); // StrictMode sahte unmount (cleanup)
    h.controller.mount(); // StrictMode yeniden mount

    await flush();
    expect(h.optimize).toHaveBeenCalledTimes(2);
    const state = h.controller.getState();
    expect(state.status).toBe('ready');
    expect(state.plan).not.toBeNull();
  });

  it('REGRESYON NEGATİF: remount sonrası 503 zarfı → hata ekranı GÖRÜNÜR (sonsuz loading YOK)', async () => {
    const h = createHarness();
    h.optimize.mockRejectedValue(
      new OptimizeServiceError('Rota servisi yapılandırılmamış.'),
    );

    h.controller.mount();
    h.controller.destroy();
    h.controller.mount();
    await flush();

    const state = h.controller.getState();
    expect(state.status).toBe('error');
    expect(state.error).toEqual({
      kind: 'routing',
      message: 'Rota servisi yapılandırılmamış.',
    });
  });
});

describe('optimize üst sınırı — sonsuz loading imkânsız', () => {
  it('NEGATİF: asılan başlangıç optimize’u → OPTIMIZE_TIMEOUT_MS sonunda error', async () => {
    const h = createHarness();
    h.optimize.mockReturnValue(new Promise<ParsedOptimizeResponse>(() => {}));
    h.controller.mount();
    await flush();
    expect(h.controller.getState().status).toBe('loading');

    await vi.advanceTimersByTimeAsync(OPTIMIZE_TIMEOUT_MS);
    const state = h.controller.getState();
    expect(state.status).toBe('error');
    expect(state.error).toEqual({ kind: 'routing', message: null });
  });

  it('NEGATİF: timeout sonrası GEÇ gelen başarı yanıtı YOK SAYILIR (error korunur)', async () => {
    const h = createHarness();
    let resolveLate: (value: ParsedOptimizeResponse) => void = () => undefined;
    h.optimize.mockReturnValue(
      new Promise<ParsedOptimizeResponse>((resolve) => {
        resolveLate = resolve;
      }),
    );
    h.controller.mount();
    await vi.advanceTimersByTimeAsync(OPTIMIZE_TIMEOUT_MS);
    expect(h.controller.getState().status).toBe('error');

    resolveLate(okResponse(['s1', 's2'], START));
    await flush();
    expect(h.controller.getState().status).toBe('error');
  });

  it('NEGATİF: asılan reroute → timeout sonunda rerouting=false, rerouteError, rota KORUNUR', async () => {
    const h = createHarness();
    h.optimize.mockImplementationOnce(async () =>
      okResponse(['s1', 's2', 's3', 's4'], START),
    );
    h.controller.mount();
    await flush();
    h.controller.start();
    await flush();

    // 2. çağrı (reroute) asılır
    h.optimize.mockReturnValueOnce(new Promise<ParsedOptimizeResponse>(() => {}));

    h.update(read(START, 0, { speedMps: 1 }));
    h.update(read({ lat: 40.44, lng: 29.72 }, 1000, { speedMps: 1 }));
    h.update(read({ lat: 40.441, lng: 29.72 }, 2000, { speedMps: 1 }));
    const pointsBefore = h.controller.getState().plan!.routeLinePoints;

    h.update(breachRead(3000, 40.4405));
    h.update(breachRead(4000, 40.4405));
    h.update(breachRead(5000, 40.4405));
    await flush();
    expect(h.controller.getState().rerouting).toBe(true);

    await vi.advanceTimersByTimeAsync(OPTIMIZE_TIMEOUT_MS);
    const state = h.controller.getState();
    expect(state.rerouting).toBe(false);
    expect(state.rerouteError).toBe('routing');
    expect(state.plan!.routeLinePoints).toEqual(pointsBefore);
  });
});

describe('durak sayısı savunması (server 2..25 kuralının client aynası)', () => {
  it('NEGATİF: 1 durakla mount → optimize İSTEĞİ GÖNDERİLMEZ, doğrudan error', async () => {
    const h = createHarness({
      stops: [{ id: 'only', name: 'Tek durak', lat: 40.44, lng: 29.72 }],
    });
    h.controller.mount();
    await flush();

    expect(h.optimize).not.toHaveBeenCalled();
    const state = h.controller.getState();
    expect(state.status).toBe('error');
    expect(state.error).toEqual({ kind: 'routing', message: null });
  });

  it('NEGATİF: 0 durakla mount → istek yok, doğrudan error', async () => {
    const h = createHarness({ stops: [] });
    h.controller.mount();
    await flush();

    expect(h.optimize).not.toHaveBeenCalled();
    expect(h.controller.getState().status).toBe('error');
  });
});
