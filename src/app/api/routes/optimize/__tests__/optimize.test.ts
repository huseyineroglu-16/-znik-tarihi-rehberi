import { beforeEach, describe, expect, it, vi } from 'vitest';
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
  });

  it('POZİTİF: geçerli girdi → optimize sıra + mesafe/süre; konum SAKLANMAZ', async () => {
    const response = await post({
      stops: STOPS,
      transportMode: 'walking',
      start: { lat: 40.4401, lng: 29.7196 },
    });
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      orderedStopIds: string[];
      legs: Array<{ distanceMeters: number; durationMin: number }>;
      totalDistanceMeters: number;
      totalDurationMin: number;
    };
    expect(body.orderedStopIds.sort()).toEqual(['ayasofya', 'nilufer-hatun', 'yesil-cami']);
    expect(body.legs).toHaveLength(STOPS.length + 1); // start→1., 2 ara, son→end
    expect(body.totalDistanceMeters).toBeGreaterThan(0);
    // Yanıt konum/kişisel veri İÇERMEZ (§16.2)
    const raw = JSON.stringify(body);
    expect(raw).not.toMatch(/"lat"|"lng"|"position"/);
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
