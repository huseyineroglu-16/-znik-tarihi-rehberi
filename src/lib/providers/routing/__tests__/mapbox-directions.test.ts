import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MapboxDirectionsError,
  createMapboxDirectionsRoutingProvider,
} from '@/lib/providers/routing/mapbox-directions';
import { optimizeStopOrder } from '@/lib/routing/optimize';
import type { LatLng, RouteStopInput, TransportMode } from '@/lib/providers/types';

/**
 * Mapbox Directions adapter testleri (görev T3 kabul kriterleri).
 * fetch tamamen mock'lanır — gerçek ağ çağrısı YOK.
 */

// ───────────── Test yardımcıları ─────────────

/** Test-only polyline6 ENCODER (üretim kodunda encoder yok). */
function encodePolyline6(points: readonly LatLng[]): string {
  const factor = 1_000_000;
  let out = '';
  let prevLat = 0;
  let prevLng = 0;
  for (const p of points) {
    const dLat = Math.round(p.lat * factor) - prevLat;
    const dLng = Math.round(p.lng * factor) - prevLng;
    prevLat += dLat;
    prevLng += dLng;
    for (const v of [dLat, dLng]) {
      let vl = v < 0 ? ~(v << 1) : v << 1;
      while (vl >= 0x20) {
        out += String.fromCharCode((0x20 | (vl & 0x1f)) + 63);
        vl >>= 5;
      }
      out += String.fromCharCode(vl + 63);
    }
  }
  return out;
}

const TOKEN = 'sk.test-secret-token';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function okDirections(waypoints: readonly LatLng[]): Response {
  return jsonResponse({
    code: 'Ok',
    routes: [
      {
        geometry: encodePolyline6(waypoints),
        legs: Array.from({ length: waypoints.length - 1 }, (_, i) => ({
          distance: 1000 + i,
          duration: 120 * (i + 1),
          summary: '',
        })),
      },
    ],
    waypoints: [],
  });
}

/** İstek URL'sinden `lng,lat;...` path'ini LatLng[] olarak çözer. */
function waypointsFromUrl(url: string): LatLng[] {
  const path = new URL(url).pathname;
  const coords = path.split('/').pop() ?? '';
  return coords.split(';').map((pair) => {
    const [lng, lat] = pair.split(',');
    return { lat: Number(lat), lng: Number(lng) };
  });
}

const P = {
  start: { lat: 40.4401, lng: 29.7196 },
  ayaSofya: { lat: 40.4295, lng: 29.7199 },
  yesilCami: { lat: 40.4383, lng: 29.7218 },
  nilufer: { lat: 40.4021, lng: 29.7254 },
  golyaka: { lat: 40.4114, lng: 29.7389 },
};

function makeInput(
  stops: Array<[string, LatLng]>,
  extra: { start?: LatLng; end?: LatLng; transportMode?: TransportMode } = {},
) {
  return {
    stops: stops.map(([id, position]) => ({ id, position })) satisfies RouteStopInput[],
    ...(extra.start ? { start: extra.start } : {}),
    ...(extra.end ? { end: extra.end } : {}),
    transportMode: (extra.transportMode ?? 'walking') as TransportMode,
  };
}

/** Adapter'ın kullanacağı waypoint dizisini (yerel çekirdek sırasıyla) kurar. */
function expectedWaypoints(input: ReturnType<typeof makeInput>): LatLng[] {
  const local = optimizeStopOrder(input);
  const byId = new Map(input.stops.map((s) => [s.id, s.position] as const));
  const ordered = local.orderedStopIds.map((id) => byId.get(id)!);
  const start = input.start ?? input.stops[0]!.position;
  const hasEnd = input.end !== undefined;
  return hasEnd ? [start, ...ordered, input.end!] : [start, ...ordered];
}

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('MAPBOX_SECRET_TOKEN', TOKEN);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

// ───────────── Pozitif ─────────────

describe('mapbox-directions adapter — başarı yolu', () => {
  it('tek istek: URL doğru, polyline6 decode, legs/totals gerçek değerlerden', async () => {
    const input = makeInput(
      [
        ['ayasofya', P.ayaSofya],
        ['yesil-cami', P.yesilCami],
        ['nilufer', P.nilufer],
      ],
      { start: P.start, end: P.golyaka },
    );
    const waypoints = expectedWaypoints(input);
    // Zengin geometri: her leg için bir ara nokta ekle (6 ondalığa
    // yuvarlanır — polyline6 gidiş-dönüş lossless olur).
    const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;
    const geometry: LatLng[] = [];
    for (let i = 0; i + 1 < waypoints.length; i++) {
      geometry.push(waypoints[i]!);
      geometry.push({
        lat: round6((waypoints[i]!.lat + waypoints[i + 1]!.lat) / 2),
        lng: round6((waypoints[i]!.lng + waypoints[i + 1]!.lng) / 2),
      });
    }
    geometry.push(waypoints[waypoints.length - 1]!);

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        code: 'Ok',
        routes: [
          {
            geometry: encodePolyline6(geometry),
            legs: waypoints.slice(1).map((_, i) => ({
              distance: 800.4 + i,
              duration: 60.5 * (i + 1),
              summary: '',
            })),
          },
        ],
        waypoints: [],
      }),
    );

    const provider = createMapboxDirectionsRoutingProvider();
    const result = await provider.optimizeStops(input);

    // Tek istek + URL denetimi (sabit host, profile, query parametreleri)
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(fetchMock.mock.calls[0]![0] as string);
    expect(url.origin).toBe('https://api.mapbox.com');
    expect(url.pathname.startsWith('/directions/v5/mapbox/walking/')).toBe(true);
    const params = url.searchParams;
    expect(params.get('access_token')).toBe(TOKEN);
    expect(params.get('alternatives')).toBe('false');
    expect(params.get('geometries')).toBe('polyline6');
    expect(params.get('overview')).toBe('full');
    expect(params.get('steps')).toBe('false');
    expect(params.get('continue_straight')).toBe('true');
    // Koordinat sırası: start + sıralı duraklar + end (lng,lat;...)
    expect(waypointsFromUrl(url.toString())).toEqual(waypoints);

    // orderedStopIds: yerel NN+2-opt çekirdeğiyle birebir
    expect(result.orderedStopIds).toEqual(
      optimizeStopOrder(input).orderedStopIds,
    );

    // legs: gerçek mesafe/süre + leg başına geometri (ara noktayla)
    expect(result.legs).toHaveLength(waypoints.length - 1);
    result.legs.forEach((leg, i) => {
      expect(leg.distanceMeters).toBe(Math.round(800.4 + i));
      expect(leg.durationMin).toBe(Math.round((60.5 * (i + 1)) / 60));
      expect(leg.geometry).toEqual([
        geometry[i * 2]!,
        geometry[i * 2 + 1]!,
        geometry[i * 2 + 2]!,
      ]);
    });

    // totals: leg toplamları
    expect(result.totalDistanceMeters).toBe(
      result.legs.reduce((acc, l) => acc + l.distanceMeters, 0),
    );
    expect(result.totalDurationMin).toBe(
      result.legs.reduce((acc, l) => acc + l.durationMin, 0),
    );
  });

  it('profile eşleme: car→driving, bike→cycling', async () => {
    for (const [mode, profile] of [
      ['car', 'driving'],
      ['bike', 'cycling'],
    ] as const) {
      fetchMock.mockReset();
      const input = makeInput(
        [
          ['a', P.ayaSofya],
          ['b', P.yesilCami],
        ],
        { start: P.start, transportMode: mode },
      );
      const waypoints = expectedWaypoints(input);
      fetchMock.mockResolvedValueOnce(okDirections(waypoints));
      const provider = createMapboxDirectionsRoutingProvider();
      await provider.optimizeStops(input);
      const url = new URL(fetchMock.mock.calls[0]![0] as string);
      expect(url.pathname.startsWith(`/directions/v5/mapbox/${profile}/`)).toBe(
        true,
      );
    }
  });

  it('26 koordinat (24 durak + start + end) → 2 sıralı istek, geometri/leg birleşik', async () => {
    const stops: Array<[string, LatLng]> = Array.from(
      { length: 24 },
      (_, i) => [`s${i}`, { lat: 40.4 + i * 0.001, lng: 29.72 }],
    );
    const input = makeInput(stops, {
      start: { lat: 40.399, lng: 29.72 },
      end: { lat: 40.430, lng: 29.72 },
    });
    const waypoints = expectedWaypoints(input);
    expect(waypoints).toHaveLength(26);

    // Mock: istek URL'sindeki koordinatlara göre dinamik yanıt.
    fetchMock.mockImplementation(async (url: string) =>
      okDirections(waypointsFromUrl(url)),
    );

    const provider = createMapboxDirectionsRoutingProvider();
    const result = await provider.optimizeStops(input);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = waypointsFromUrl(fetchMock.mock.calls[0]![0] as string);
    const second = waypointsFromUrl(fetchMock.mock.calls[1]![0] as string);
    expect(first).toHaveLength(25); // ≤25 koordinat/istek
    expect(second).toHaveLength(2);
    // Parçalar ara noktayı paylaşır (birleşik geometri kesintisiz).
    expect(second[0]).toEqual(first[first.length - 1]);
    expect(first[0]).toEqual(waypoints[0]);
    expect(second[second.length - 1]).toEqual(waypoints[25]);

    // Birleşik legs: 25 leg, toplam geometri 26 waypoint'i kapsar.
    expect(result.legs).toHaveLength(25);
    const allPoints = result.legs.flatMap((l) => l.geometry!);
    expect(allPoints[0]).toEqual(waypoints[0]);
    expect(allPoints[allPoints.length - 1]).toEqual(waypoints[25]);
    expect(result.totalDistanceMeters).toBe(
      result.legs.reduce((acc, l) => acc + l.distanceMeters, 0),
    );
  });

  it('27 koordinat (25 durak) → 2 sıralı istek (25 + 3 koordinat)', async () => {
    const stops: Array<[string, LatLng]> = Array.from(
      { length: 25 },
      (_, i) => [`s${i}`, { lat: 40.4 + i * 0.001, lng: 29.72 }],
    );
    const input = makeInput(stops, {
      start: { lat: 40.399, lng: 29.72 },
      end: { lat: 40.431, lng: 29.72 },
    });
    const waypoints = expectedWaypoints(input);
    expect(waypoints).toHaveLength(27);

    fetchMock.mockImplementation(async (url: string) =>
      okDirections(waypointsFromUrl(url)),
    );

    const provider = createMapboxDirectionsRoutingProvider();
    const result = await provider.optimizeStops(input);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = waypointsFromUrl(fetchMock.mock.calls[0]![0] as string);
    const second = waypointsFromUrl(fetchMock.mock.calls[1]![0] as string);
    expect(first).toHaveLength(25);
    expect(second).toHaveLength(3);
    expect(second[0]).toEqual(first[first.length - 1]);
    expect(result.legs).toHaveLength(26);
  });

  it('start verilmezse yerel çekirdek semantiği: ilk durak başlangıç olur', async () => {
    const input = makeInput([
      ['a', P.ayaSofya],
      ['b', P.yesilCami],
      ['c', P.nilufer],
    ]);
    const waypoints = expectedWaypoints(input);
    expect(waypoints).toHaveLength(4); // start(=stops[0]) + 3 durak (end yok → son durakta biter)

    fetchMock.mockImplementation(async (url: string) =>
      okDirections(waypointsFromUrl(url)),
    );
    const provider = createMapboxDirectionsRoutingProvider();
    const result = await provider.optimizeStops(input);

    expect(result.legs).toHaveLength(3); // kontrat: durak sayısı (end yok → spurious leg YOK)
    expect(result.orderedStopIds).toEqual(
      optimizeStopOrder(input).orderedStopIds,
    );
  });

  it('geçici ağ hatası → tam 1 retry ile başarı', async () => {
    const input = makeInput(
      [
        ['a', P.ayaSofya],
        ['b', P.yesilCami],
      ],
      { start: P.start },
    );
    fetchMock
      .mockRejectedValueOnce(new TypeError('fetch failed')) // geçici ağ hatası
      .mockImplementationOnce(async (url: string) =>
        okDirections(waypointsFromUrl(url)),
      );

    const provider = createMapboxDirectionsRoutingProvider();
    const result = await provider.optimizeStops(input);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    // 2 durak + start (end yok) → 2 leg
    expect(result.legs).toHaveLength(2);
  });
});

// ───────────── Negatif / güvenlik ─────────────

describe('mapbox-directions adapter — hata yolları (fail-closed)', () => {
  it('token yok → tipli missing-token hatası, istek HİÇ denenmez', async () => {
    vi.stubEnv('MAPBOX_SECRET_TOKEN', '');
    const provider = createMapboxDirectionsRoutingProvider();
    const input = makeInput([
      ['a', P.ayaSofya],
      ['b', P.yesilCami],
    ]);
    await expect(provider.optimizeStops(input)).rejects.toMatchObject({
      code: 'missing-token',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Mapbox 4xx → tipli mapbox-error (status + safeCode), retry yok', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ code: 'TokenInvalid' }, 401),
    );
    const provider = createMapboxDirectionsRoutingProvider();
    const input = makeInput([
      ['a', P.ayaSofya],
      ['b', P.yesilCami],
    ]);
    const error = await provider
      .optimizeStops(input)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MapboxDirectionsError);
    expect(error).toMatchObject({
      code: 'mapbox-error',
      status: 401,
      safeCode: 'TokenInvalid',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('Mapbox 5xx + çözümlenemeyen gövde → mapbox-error, safeCode unknown', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('<html>bad gateway</html>', { status: 502 }),
    );
    const provider = createMapboxDirectionsRoutingProvider();
    const input = makeInput([
      ['a', P.ayaSofya],
      ['b', P.yesilCami],
    ]);
    await expect(provider.optimizeStops(input)).rejects.toMatchObject({
      code: 'mapbox-error',
      status: 502,
      safeCode: 'unknown',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('200 + code:"NoRoute" + boş routes → tipli no-route', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ code: 'NoRoute', routes: [] }),
    );
    const provider = createMapboxDirectionsRoutingProvider();
    const input = makeInput([
      ['a', P.ayaSofya],
      ['b', P.yesilCami],
    ]);
    await expect(provider.optimizeStops(input)).rejects.toMatchObject({
      code: 'no-route',
    });
  });

  it('geçersiz yanıt biçimleri → invalid-response', async () => {
    const provider = createMapboxDirectionsRoutingProvider();
    const input = makeInput([
      ['a', P.ayaSofya],
      ['b', P.yesilCami],
    ]);

    const cases: Array<{ name: string; body: unknown }> = [
      { name: 'routes yok', body: { code: 'Ok' } },
      { name: 'geometry sayı', body: { code: 'Ok', routes: [{ geometry: 42, legs: [] }] } },
      {
        name: 'bozuk polyline',
        body: { code: 'Ok', routes: [{ geometry: '!!!', legs: [{ distance: 1, duration: 1 }] }] },
      },
      {
        name: 'WGS84 dışı decode edilen nokta',
        body: {
          code: 'Ok',
          routes: [
            {
              geometry: encodePolyline6([
                { lat: 0, lng: 0 },
                { lat: 95, lng: 10 },
              ]),
              legs: [{ distance: 1, duration: 1 }],
            },
          ],
        },
      },
      {
        name: 'leg sayısı uyuşmaz (API leg sayısı waypoint-1 eşit değil)',
        body: {
          code: 'Ok',
          routes: [
            {
              geometry: encodePolyline6([P.ayaSofya, P.yesilCami, P.nilufer]),
              legs: [
                { distance: 1, duration: 1 },
                { distance: 2, duration: 2 },
                { distance: 3, duration: 3 },
              ],
            },
          ],
        },
      },
      {
        name: 'negatif duration',
        body: {
          code: 'Ok',
          routes: [
            {
              geometry: encodePolyline6([P.ayaSofya, P.yesilCami]),
              legs: [{ distance: 1, duration: -5 }],
            },
          ],
        },
      },
    ];

    for (const { name, body } of cases) {
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(jsonResponse(body));
      await expect(provider.optimizeStops(input), name).rejects.toMatchObject({
        code: 'invalid-response',
      });
    }
  });

  it('timeout → tipli timeout hatası, retry yok (bütçe korunur)', async () => {
    vi.stubEnv('MAPBOX_DIRECTIONS_TIMEOUT_MS', '20');
    fetchMock.mockImplementation(
      (_url: string, init?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason ?? new Error('aborted'));
          });
        }),
    );

    const provider = createMapboxDirectionsRoutingProvider();
    const input = makeInput([
      ['a', P.ayaSofya],
      ['b', P.yesilCami],
    ]);
    await expect(provider.optimizeStops(input)).rejects.toMatchObject({
      code: 'timeout',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1); // timeout retry'sız
  });

  it('ağ hatası ikinci denemede de olursa → hata yayılır, 2 deneme üst sınırı', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockRejectedValueOnce(new TypeError('fetch failed'));

    const provider = createMapboxDirectionsRoutingProvider();
    const input = makeInput([
      ['a', P.ayaSofya],
      ['b', P.yesilCami],
    ]);
    await expect(provider.optimizeStops(input)).rejects.toBeInstanceOf(
      TypeError,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('girdi koordinatı WGS84 dışı → RangeError, istek yok', async () => {
    const provider = createMapboxDirectionsRoutingProvider();
    await expect(
      provider.optimizeStops(
        makeInput([
          ['a', { lat: 95, lng: 29.7 }],
          ['b', P.yesilCami],
        ]),
      ),
    ).rejects.toBeInstanceOf(RangeError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('durak sayısı > 25 → çekirdek RangeError (spec §8.3)', async () => {
    const provider = createMapboxDirectionsRoutingProvider();
    const stops = Array.from({ length: 26 }, (_, i) => [
      `s${i}`,
      { lat: 40.4 + i * 0.001, lng: 29.72 },
    ] as [string, LatLng]);
    await expect(provider.optimizeStops(makeInput(stops))).rejects.toBeInstanceOf(
      RangeError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

// ───────────── Gizlilik (spec §16.2) ─────────────

describe('mapbox-directions adapter — log/koordinat sızıntısı yok (§16.2)', () => {
  it("hata yollarında console'a HİÇBİR ŞEY yazılmaz; hata mesajı koordinat/URL/token içermez", async () => {
    const spies = [
      vi.spyOn(console, 'log').mockImplementation(() => {}),
      vi.spyOn(console, 'error').mockImplementation(() => {}),
      vi.spyOn(console, 'warn').mockImplementation(() => {}),
      vi.spyOn(console, 'info').mockImplementation(() => {}),
      vi.spyOn(console, 'debug').mockImplementation(() => {}),
    ];

    try {
      const input = makeInput([
        ['a', P.ayaSofya],
        ['b', P.yesilCami],
      ]);
      const provider = createMapboxDirectionsRoutingProvider();

      // 4xx
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(jsonResponse({ code: 'NoSegment' }, 404));
      const err4xx = (await provider.optimizeStops(input).catch((e) => e)) as MapboxDirectionsError;
      expect(err4xx.code).toBe('mapbox-error');

      // timeout
      fetchMock.mockReset();
      vi.stubEnv('MAPBOX_DIRECTIONS_TIMEOUT_MS', '10');
      fetchMock.mockImplementation(
        (_u: string, init?: { signal?: AbortSignal }) =>
          new Promise((_r, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(init.signal?.reason ?? new Error('aborted')),
            );
          }),
      );
      const errTimeout = (await provider.optimizeStops(input).catch((e) => e)) as MapboxDirectionsError;
      expect(errTimeout.code).toBe('timeout');
      vi.unstubAllEnvs();
      vi.stubEnv('MAPBOX_SECRET_TOKEN', TOKEN); // sonraki senaryolar için geri koy

      // no-route
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(jsonResponse({ code: 'NoRoute', routes: [] }));
      const errNoRoute = (await provider.optimizeStops(input).catch((e) => e)) as MapboxDirectionsError;
      expect(errNoRoute.code).toBe('no-route');

      // Hiçbir console çağrısı olmamalı (negatif test).
      for (const spy of spies) {
        expect(spy).not.toHaveBeenCalled();
      }

      // Hata mesajları generic — koordinat, URL, token içermemeli.
      for (const err of [err4xx, errTimeout, errNoRoute]) {
        expect(err.message).not.toMatch(/40\.4|29\.7|api\.mapbox|sk\./);
        expect(String(err.status ?? '')).not.toContain(TOKEN);
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it('başarı yolunda da console çağrısı yoktur', async () => {
    const spies = [
      vi.spyOn(console, 'log').mockImplementation(() => {}),
      vi.spyOn(console, 'error').mockImplementation(() => {}),
      vi.spyOn(console, 'warn').mockImplementation(() => {}),
    ];
    try {
      const input = makeInput([
        ['a', P.ayaSofya],
        ['b', P.yesilCami],
      ]);
      fetchMock.mockImplementation(async (url: string) =>
        okDirections(waypointsFromUrl(url)),
      );
      const provider = createMapboxDirectionsRoutingProvider();
      await provider.optimizeStops(input);
      for (const spy of spies) {
        expect(spy).not.toHaveBeenCalled();
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});
