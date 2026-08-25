import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * GET /api/cities/{citySlug}/map-models — public 3D model API'si
 * (spec §8.3, §10.4 savunma derinliği, §21.3/§21.5 public görünürlük).
 *
 * Bu uç, upload→publish akışının PUBLIC görünürlük ucudur: yalnızca
 * published + moderationStatus=APPROVED + malwareScanStatus=CLEAN modeller
 * döner (kanonik publishedMapModelsWhere); internal alanlar (id, moderation/scan durumu)
 * yanıta SIZMAZ.
 */

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findFirst: vi.fn() },
    mapModel3D: { findMany: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { GET as listMapModels } from '@/app/api/cities/[citySlug]/map-models/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const cityFindFirst = vi.mocked(prisma.city.findFirst);
const modelFindMany = vi.mocked(prisma.mapModel3D.findMany);

const CITY = {
  id: 'city-1',
  slug: 'iznik',
  name: { tr: 'İznik' },
  country: 'TR',
  centerLat: 40.44,
  centerLng: 29.72,
  defaultZoom: 15,
  boundingBox: { west: 29.6, south: 40.35, east: 29.8, north: 40.5 },
  supportedLangs: ['tr', 'en'],
  defaultLang: 'tr',
  coverImage: null,
  themeColor: null,
  publishedAt: new Date(),
};

function modelRecord(overrides: Record<string, unknown> = {}) {
  return {
    name: { tr: 'Bizans Surları' },
    description: null,
    category: 'city_wall',
    lat: 40.4291,
    lng: 29.7211,
    rotationX: 0,
    rotationY: 0,
    rotationZ: 0,
    scale: 1,
    altitudeOffset: 0,
    minZoom: 12,
    maxZoom: 20,
    glbUrl: 'https://cdn.example.test/media/2026/wall.glb',
    lowGlbUrl: null,
    posterUrl: 'https://cdn.example.test/media/2026/wall.jpg',
    thumbnail: null,
    fileChecksum: 'a'.repeat(64),
    modelFileChecksum: 'a'.repeat(64),
    ...overrides,
  };
}

function get(path: string): Promise<Response> {
  const request = new NextRequest(`http://localhost${path}`, { method: 'GET' });
  return listMapModels(request, {
    params: Promise.resolve({ citySlug: 'iznik' }),
  }) as Promise<Response>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.example.test');
  resetRateLimitStoreForTests();
  cityFindFirst.mockResolvedValue(CITY as never);
  modelFindMany.mockResolvedValue([modelRecord()] as never);
});

afterEach(() => vi.unstubAllEnvs());

describe('GET /api/cities/{citySlug}/map-models (spec §8.3, §10.4)', () => {
  it('POZİTİF: published şehir → modeller render alanlarıyla döner', async () => {
    const response = await get('/api/cities/iznik/map-models');
    expect(response.status).toBe(200);
    const body = (await response.json()) as { models: Array<Record<string, unknown>> };
    expect(body.models).toHaveLength(1);
    expect(body.models[0]!.glbUrl).toBe('https://cdn.example.test/media/2026/wall.glb');
    expect(body.models[0]!.rotation).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('kanonik publishedMapModelsWhere: published + APPROVED + CLEAN + şehir published', async () => {
    await get('/api/cities/iznik/map-models');
    const where = (modelFindMany.mock.calls[0]![0] as { where: Record<string, unknown> })
      .where;
    // §10.4 savunma derinliği: INFECTED/ERROR/PENDING kayıt published=true
    // olsa bile bu filtre nedeniyle public API'de DÖNMEZ.
    expect(where.published).toBe(true);
    expect(where.malwareScanStatus).toBe('CLEAN');
    expect(where.moderationStatus).toBe('APPROVED');
    expect(where.cityId).toBe('city-1');
    expect(where.city).toEqual({ published: true });
  });

  it('NEGATİF: APPROVED + CLEAN olsa bile CDN allowlist dışı URL olan satır public dönmez', async () => {
    modelFindMany.mockResolvedValue([
      modelRecord(),
      modelRecord({ glbUrl: 'https://evil.example/model.glb' }),
      modelRecord({ posterUrl: 'https://evil.example/poster.jpg' }),
      modelRecord({ lowGlbUrl: 'https://evil.example/low.glb' }),
      modelRecord({ thumbnail: 'https://evil.example/thumbnail.jpg' }),
    ] as never);

    const response = await get('/api/cities/iznik/map-models');
    const body = (await response.json()) as { models: Array<Record<string, unknown>> };

    expect(response.status).toBe(200);
    expect(body.models).toHaveLength(1);
    expect(body.models[0]!.glbUrl).toBe('https://cdn.example.test/media/2026/wall.glb');
    expect(body.models[0]!.posterUrl).toBe('https://cdn.example.test/media/2026/wall.jpg');
  });

  it('POZİTİF: ana model SHA-256 bütünlük değeri public DTO ile döner', async () => {
    const response = await get('/api/cities/iznik/map-models');
    const body = (await response.json()) as { models: Array<Record<string, unknown>> };
    const model = body.models[0]!;
    expect(Object.keys(model).sort()).toEqual(
      [
        'altitudeOffset',
        'category',
         'glbUrl',
         'fileChecksum',
        'lat',
        'lng',
        'maxZoom',
        'minZoom',
        'name',
        'posterUrl',
        'rotation',
        'scale',
      ].sort(),
    );
    expect(model.fileChecksum).toBe('a'.repeat(64));
    expect(model.id).toBeUndefined();
    expect(model.moderationStatus).toBeUndefined();
    expect(model.malwareScanStatus).toBeUndefined();
    expect(model.createdBy).toBeUndefined();
  });

  it('POZİTİF: low-poly ve poster checksum değerleri güvenli DTO ile eşlenir', async () => {
    modelFindMany.mockResolvedValue([
      modelRecord({
        lowGlbUrl: 'https://cdn.example.test/media/2026/wall-low.glb',
        lowModelFileChecksum: 'b'.repeat(64),
        posterFileChecksum: 'c'.repeat(64),
      }),
    ] as never);

    const response = await get('/api/cities/iznik/map-models');
    const body = (await response.json()) as {
      models: Array<Record<string, unknown>>;
    };

    expect(body.models[0]).toEqual(
      expect.objectContaining({
        lowGlbUrl: 'https://cdn.example.test/media/2026/wall-low.glb',
        lowModelFileChecksum: 'b'.repeat(64),
        posterFileChecksum: 'c'.repeat(64),
      }),
    );
  });

  it('NEGATİF: unpublished/olmayan şehir → 404 (model SORGULANMAZ)', async () => {
    cityFindFirst.mockResolvedValue(null as never);
    const response = await get('/api/cities/gizli-sehir/map-models');
    expect(response.status).toBe(404);
    expect(modelFindMany).not.toHaveBeenCalled();
  });

  it('NEGATİF: geçersiz citySlug biçimi → 400', async () => {
    const request = new NextRequest('http://localhost/api/cities/INVALID/map-models', {
      method: 'GET',
    });
    const response = (await listMapModels(request, {
      params: Promise.resolve({ citySlug: 'INVALID' }),
    })) as Response;
    expect(response.status).toBe(400);
  });

  it('bbox filtresi: geçerli → where lat/lng aralığı; geçersiz → 400', async () => {
    await get('/api/cities/iznik/map-models?bbox=29.6,40.35,29.8,40.5');
    const where = (modelFindMany.mock.calls[0]![0] as { where: Record<string, unknown> })
      .where;
    expect(where.lat).toEqual({ gte: 40.35, lte: 40.5 });
    expect(where.lng).toEqual({ gte: 29.6, lte: 29.8 });

    const bad = await get('/api/cities/iznik/map-models?bbox=29.6,40.35');
    expect(bad.status).toBe(400);
  });

  it('zoom filtresi: geçerli → minZoom≤z≤maxZoom; aralık dışı → 400', async () => {
    await get('/api/cities/iznik/map-models?zoom=15');
    const where = (modelFindMany.mock.calls[0]![0] as { where: Record<string, unknown> })
      .where;
    expect(where.minZoom).toEqual({ lte: 15 });
    expect(where.maxZoom).toEqual({ gte: 15 });

    const bad = await get('/api/cities/iznik/map-models?zoom=99');
    expect(bad.status).toBe(400);
  });

  it('rate limit aşımı → 429 + Retry-After (§8.5)', async () => {
    process.env.RATE_LIMIT_PUBLIC_READ_PER_MIN = '2';
    let last: Response | undefined;
    for (let i = 0; i < 3; i += 1) {
      last = await get('/api/cities/iznik/map-models');
    }
    delete process.env.RATE_LIMIT_PUBLIC_READ_PER_MIN;
    resetRateLimitStoreForTests();
    expect(last!.status).toBe(429);
    expect(last!.headers.get('retry-after')).not.toBeNull();
  });
});
