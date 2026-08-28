import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findFirst: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { POST as optimize } from '@/app/api/routes/optimize/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const ROUTE_CTX = { params: Promise.resolve({} as Record<string, string>) };

function post(body: unknown): Promise<Response> {
  const request = new NextRequest('http://localhost/api/routes/optimize', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return optimize(request, ROUTE_CTX) as Promise<Response>;
}

const STOPS = [
  { id: 'ayasofya', lat: 40.4295, lng: 29.7199 },
  { id: 'yesil-cami', lat: 40.4383, lng: 29.7218 },
  { id: 'nilufer-hatun', lat: 40.4021, lng: 29.7254 },
];

describe('POST /api/routes/optimize (spec §8.3, §8.5, §16.2)', () => {
  beforeEach(() => {
    resetRateLimitStoreForTests();
    vi.unstubAllEnvs();
    // Bu describe yerel sağlayıcı regresyonlarını kapsar (default
    // sağlayıcı mapbox-directions'dır — ayrı describe'da test edilir).
    vi.stubEnv('ROUTING_PROVIDER', 'local');
  });

  it('POZİTİF (local): geçerli girdi → sıra + mesafe/süre + 2 nokta geometry; approximate:true', async () => {
    const response = await post({
      stops: STOPS,
      transportMode: 'walking',
      start: { lat: 40.4401, lng: 29.7196 },
    });
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      orderedStopIds: string[];
      approximate: boolean;
      legs: Array<{
        distanceMeters: number;
        durationMin: number;
        geometry: Array<{ lat: number; lng: number }>;
      }>;
      totalDistanceMeters: number;
      totalDurationMin: number;
    };
    expect(body.approximate).toBe(true); // yerel sağlayıcı = düz çizgi yaklaşık
    expect(body.orderedStopIds.sort()).toEqual(['ayasofya', 'nilufer-hatun', 'yesil-cami']);
    expect(body.legs).toHaveLength(STOPS.length); // start→1., 2 ara (end yok → son durakta biter)
    expect(body.totalDistanceMeters).toBeGreaterThan(0);
    // Yerel sağlayıcı: her leg düz çizgi → 2 nokta geometry (uçlar).
    for (const leg of body.legs) {
      expect(leg.geometry).toHaveLength(2);
    }
    // Konum verisi DB/log/analytics'e yazılmaz (§16.2); yanıtta durak
    // kimlikleri yalnızca orderedStopIds olarak döner.
    expect(body.orderedStopIds).toEqual(
      expect.arrayContaining(['ayasofya', 'yesil-cami', 'nilufer-hatun']),
    );
  });

  it('NEGATİF: durak sayısı > 25 → 400 (spec §8.3 sınırı)', async () => {
    const many = Array.from({ length: 26 }, (_, i) => ({
      id: `s${i}`,
      lat: 40 + i * 0.001,
      lng: 29.7,
    }));
    const response = await post({ stops: many, transportMode: 'walking' });
    expect(response.status).toBe(400);
  });

  it('NEGATİF: durak sayısı < 2 → 400', async () => {
    const response = await post({
      stops: [{ id: 'a', lat: 40.4, lng: 29.7 }],
      transportMode: 'walking',
    });
    expect(response.status).toBe(400);
  });

  it('NEGATİF: geçersiz koordinat → 400 (lat 999 / lng -200)', async () => {
    const bad1 = await post({
      stops: [
        { id: 'a', lat: 999, lng: 29.7 },
        { id: 'b', lat: 40.4, lng: 29.7 },
      ],
      transportMode: 'walking',
    });
    expect(bad1.status).toBe(400);

    const bad2 = await post({
      stops: [
        { id: 'a', lat: 40.4, lng: -200 },
        { id: 'b', lat: 40.4, lng: 29.7 },
      ],
      transportMode: 'walking',
    });
    expect(bad2.status).toBe(400);
  });

  it('NEGATİF: transport whitelist dışı → 400 (spec §7.10)', async () => {
    const response = await post({
      stops: STOPS,
      transportMode: 'helicopter',
    });
    expect(response.status).toBe(400);
  });

  it('NEGATİF: bilinmeyen top-level alan → 400 (mass-assignment önleme)', async () => {
    const response = await post({
      stops: STOPS,
      transportMode: 'walking',
      isAdmin: true,
      note: '<script>alert(1)</script>',
    });
    expect(response.status).toBe(400);
  });

  it('NEGATİF: durak nesnesinde bilinmeyen alan → 400', async () => {
    const response = await post({
      stops: [{ id: 'a', lat: 40.4, lng: 29.7, extraField: 'x' }, ...STOPS.slice(1)],
      transportMode: 'walking',
    });
    expect(response.status).toBe(400);
  });

  it('NEGATİF: payload enjeksiyonu — string içinde script taşıyan id desenle reddedilir', async () => {
    const response = await post({
      stops: [
        { id: '<img src=x onerror=alert(1)>', lat: 40.4, lng: 29.7 },
        { id: 'b', lat: 40.41, lng: 29.71 },
      ],
      transportMode: 'walking',
    });
    expect(response.status).toBe(400);
  });

  it('NEGATİF: bozuk JSON → 400', async () => {
    const request = new NextRequest('http://localhost/api/routes/optimize', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{broken',
    });
    const response = (await optimize(request, ROUTE_CTX)) as Response;
    expect(response.status).toBe(400);
  });

  it('NEGATİF: rate limit — sınır üzerinde 429 + Retry-After', async () => {
    vi.stubEnv('RATE_LIMIT_ROUTE_OPTIMIZE_PER_MIN', '3');
    const ok = await post({ stops: STOPS, transportMode: 'car' });
    expect(ok.status).toBe(200);
    await post({ stops: STOPS, transportMode: 'car' });
    await post({ stops: STOPS, transportMode: 'car' });
    const limited = await post({ stops: STOPS, transportMode: 'car' });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
  });

  it('NEGATİF: GET metodu → 405', async () => {
    const request = new NextRequest('http://localhost/api/routes/optimize', {
      method: 'GET',
    });
    const response = (await optimize(request, ROUTE_CTX)) as Response;
    expect(response.status).toBe(405);
  });
});

// ═══════════════ mapbox-directions sağlayıcısı (default; görev T4) ═══════════════

/** Test-only polyline6 ENCODER (üretim kodunda encoder yok). */
function encodePolyline6(points: ReadonlyArray<{ lat: number; lng: number }>): string {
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** İstek URL'sinden `lng,lat;...` path'ini koordinat listesine çözer. */
function waypointsFromUrl(url: string): Array<{ lat: number; lng: number }> {
  const coords = new URL(url).pathname.split('/').pop() ?? '';
  return coords.split(';').map((pair) => {
    const [lng, lat] = pair.split(',');
    return { lat: Number(lat), lng: Number(lng) };
  });
}

const MB_TOKEN = 'sk.test-secret-token';
const fetchMock = vi.fn();

describe('POST /api/routes/optimize — mapbox-directions sağlayıcısı (ADR-0010)', () => {
  beforeEach(() => {
    resetRateLimitStoreForTests();
    vi.unstubAllEnvs();
    // ROUTING_PROVIDER verilmez → default mapbox-directions.
    vi.stubEnv('MAPBOX_SECRET_TOKEN', MB_TOKEN);
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('POZİTİF: Directions mock → geometry’li yanıt + approximate:false', async () => {
    // 2 durak + start + end → 3 leg; her leg için 1 ara noktalı geometri.
    const waypoints = [
      { lat: 40.4401, lng: 29.7196 }, // start
      { lat: 40.4383, lng: 29.7218 },
      { lat: 40.4295, lng: 29.7199 },
      { lat: 40.4021, lng: 29.7254 }, // end
    ];
    const geometry: Array<{ lat: number; lng: number }> = [];
    for (let i = 0; i + 1 < waypoints.length; i++) {
      geometry.push(waypoints[i]!);
      geometry.push({
        lat: Math.round(((waypoints[i]!.lat + waypoints[i + 1]!.lat) / 2) * 1e6) / 1e6,
        lng: Math.round(((waypoints[i]!.lng + waypoints[i + 1]!.lng) / 2) * 1e6) / 1e6,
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

    const response = await post({
      stops: [
        { id: 'ayasofya', lat: 40.4295, lng: 29.7199 },
        { id: 'yesil-cami', lat: 40.4383, lng: 29.7218 },
      ],
      transportMode: 'walking',
      start: { lat: 40.4401, lng: 29.7196 },
      end: { lat: 40.4021, lng: 29.7254 },
    });
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      approximate: boolean;
      orderedStopIds: string[];
      legs: Array<{
        distanceMeters: number;
        durationMin: number;
        geometry: Array<{ lat: number; lng: number }>;
      }>;
      totalDistanceMeters: number;
    };
    expect(body.approximate).toBe(false); // gerçek yol geometrisi
    expect(body.orderedStopIds).toEqual(['yesil-cami', 'ayasofya']);
    expect(body.legs).toHaveLength(3);
    // Gerçek mesafe/süre değerleri Directions'tan (yuvarlanmış).
    expect(body.legs[0]!.distanceMeters).toBe(800);
    expect(body.legs[0]!.durationMin).toBe(1);
    // Leg geometrileri: [wp, ara nokta, wp] — gerçek yol geometrisi.
    expect(body.legs[0]!.geometry).toEqual(geometry.slice(0, 3));
    expect(body.legs[2]!.geometry).toEqual(geometry.slice(4));
    // Directions URL'i: sabit host + secret token query'de (server-side).
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(fetchMock.mock.calls[0]![0] as string);
    expect(url.origin).toBe('https://api.mapbox.com');
    expect(url.searchParams.get('access_token')).toBe(MB_TOKEN);
  });

  it('NEGATİF: Directions 500 → 502 ROUTING_UNAVAILABLE güvenli zarfı', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('<html>boom</html>', { status: 500 }),
    );

    const response = await post({
      stops: STOPS.slice(0, 2),
      transportMode: 'walking',
    });
    expect(response.status).toBe(502);

    const body = (await response.json()) as {
      error: { code: string; message: string };
    };
    expect(body.error.code).toBe('ROUTING_UNAVAILABLE');
    // Generic mesaj — koordinat/token/upstream gövdesi SIZMAZ.
    const raw = JSON.stringify(body);
    expect(raw).not.toMatch(/40\.4|29\.7|sk\.|boom/);
  });

  it('NEGATİF: MAPBOX_SECRET_TOKEN yok → 503 ROUTING_NOT_CONFIGURED; Directions çağrılmaz', async () => {
    vi.stubEnv('MAPBOX_SECRET_TOKEN', '');

    const response = await post({
      stops: STOPS.slice(0, 2),
      transportMode: 'walking',
    });
    expect(response.status).toBe(503);

    const body = (await response.json()) as {
      error: { code: string };
    };
    expect(body.error.code).toBe('ROUTING_NOT_CONFIGURED');
    expect(fetchMock).not.toHaveBeenCalled(); // fail-closed: istek denenmez
  });

  it('POZİTİF/GÜVENLİK: >5000 noktalı geometri → üst sınıra basitleştirme, uçlar korunur', async () => {
    // Mock: istek URL'sindeki waypoint'ler arasında zikzak (±4 m, 2 m
    // toleransıyla DP çoğunu atamaz) → sert nokta sınırı devreye girer.
    fetchMock.mockImplementation(async (url: string) => {
      const waypoints = waypointsFromUrl(url);
      const geometry: Array<{ lat: number; lng: number }> = [];
      const zigzagLat = 0.000036; // ~4 m
      const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;
      for (let i = 0; i + 1 < waypoints.length; i++) {
        geometry.push(waypoints[i]!);
        const steps = 2200; // segment başına → toplam > 5000 nokta
        for (let s = 1; s <= steps; s++) {
          const t = s / (steps + 1);
          geometry.push({
            lat: round6(
              waypoints[i]!.lat +
                (waypoints[i + 1]!.lat - waypoints[i]!.lat) * t +
                (s % 2 === 0 ? zigzagLat : -zigzagLat),
            ),
            lng: round6(
              waypoints[i]!.lng +
                (waypoints[i + 1]!.lng - waypoints[i]!.lng) * t,
            ),
          });
        }
      }
      geometry.push(waypoints[waypoints.length - 1]!);

      return jsonResponse({
        code: 'Ok',
        routes: [
          {
            geometry: encodePolyline6(geometry),
            legs: waypoints.slice(1).map((_, i) => ({
              distance: 1000 + i,
              duration: 120,
              summary: '',
            })),
          },
        ],
        waypoints: [],
      });
    });

    const response = await post({
      stops: [
        { id: 'a', lat: 40.4383, lng: 29.7218 },
        { id: 'b', lat: 40.4295, lng: 29.7199 },
      ],
      transportMode: 'walking',
      start: { lat: 40.4401, lng: 29.7196 },
      end: { lat: 40.4021, lng: 29.7254 },
    });
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      approximate: boolean;
      legs: Array<{ geometry: Array<{ lat: number; lng: number }> }>;
    };
    expect(body.approximate).toBe(false);

    // Directions yanıtındaki geometri > 5000 noktaydı (~6600) →
    // toplam leg noktası üst sınırı aşamaz.
    const total = body.legs.reduce((sum, leg) => sum + leg.geometry.length, 0);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(5000);

    // Uç noktalar (start/end) basitleştirmeden sonra da korunur.
    const first = body.legs[0]!.geometry[0]!;
    expect(first.lat).toBeCloseTo(40.4401, 6);
    expect(first.lng).toBeCloseTo(29.7196, 6);
    const lastLeg = body.legs[body.legs.length - 1]!;
    const last = lastLeg.geometry[lastLeg.geometry.length - 1]!;
    expect(last.lat).toBeCloseTo(40.4021, 6);
    expect(last.lng).toBeCloseTo(29.7254, 6);
  });
});
