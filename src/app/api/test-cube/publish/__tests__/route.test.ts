import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    mapModel3D: { findUnique: vi.fn(), update: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { POST } from '@/app/api/test-cube/publish/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import { setUploadStorageForTests } from '@/lib/upload/storage';
import { MemoryStorage } from '@/lib/upload/__tests__/helpers';
import { routeCtx } from '@/app/api/admin/__tests__/helpers';

const mapModelFindUnique = vi.mocked(prisma.mapModel3D.findUnique);
const mapModelUpdate = vi.mocked(prisma.mapModel3D.update);
const auditCreate = vi.mocked(prisma.auditLog.create);

const MODEL_ID = '33333333-3333-4333-8333-333333333333';
const GLB_KEY = '2026/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.glb';
const POSTER_KEY = '2026/aaaaaaaa-bbbb-4ccc-8ddd-ffffffffffff.png';
const storage = new MemoryStorage();

function request(): NextRequest {
  return new NextRequest('http://localhost/api/test-cube/publish', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: MODEL_ID }),
  });
}

function record(overrides: Record<string, unknown> = {}) {
  return {
    id: MODEL_ID,
    cityId: '11111111-1111-4111-8111-111111111111',
    createdBy: 'test-cube-dev',
    category: 'test',
    published: false,
    publishedAt: null,
    malwareScanStatus: 'CLEAN',
    moderationStatus: 'PENDING',
    glbUrl: `quarantine://${GLB_KEY}`,
    lowGlbUrl: null,
    posterUrl: `quarantine://${POSTER_KEY}`,
    ...overrides,
  };
}

describe('POST /api/test-cube/publish güvenlik sınırı', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.example.test');
    resetRateLimitStoreForTests();
    storage.files.clear();
    storage.promoted.length = 0;
    storage.deleted.length = 0;
    setUploadStorageForTests(storage);
    auditCreate.mockResolvedValue({} as never);
    mapModelFindUnique.mockResolvedValue(record() as never);
    mapModelUpdate.mockResolvedValue({} as never);
    storage.files.set(GLB_KEY, { data: new Uint8Array([1]), contentType: 'model/gltf-binary' });
    storage.files.set(POSTER_KEY, { data: new Uint8Array([1]), contentType: 'image/png' });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    setUploadStorageForTests(undefined);
  });

  it('başka bir map_model kaydı ID ile publish edilemez → güvenli 404', async () => {
    mapModelFindUnique.mockResolvedValue(
      record({ createdBy: 'admin-1', category: 'city_wall' }) as never,
    );

    const response = await POST(request(), routeCtx({}));

    expect(response.status).toBe(404);
    expect(mapModelUpdate).not.toHaveBeenCalled();
    expect(storage.promoted).toHaveLength(0);
  });

  it('yalnız test-cube-dev + category=test kaydı publish akışına girebilir', async () => {
    const response = await POST(request(), routeCtx({}));

    expect(response.status).toBe(200);
    expect(storage.promoted).toEqual(expect.arrayContaining([GLB_KEY, POSTER_KEY]));
    expect(mapModelUpdate).toHaveBeenCalled();
  });

  it('production guard → 404', async () => {
    vi.stubEnv('NODE_ENV', 'production');

    const response = await POST(request(), routeCtx({}));

    expect(response.status).toBe(404);
    expect(mapModelFindUnique).not.toHaveBeenCalled();
  });

  it('flag kapalıysa staging/test ortamında da 404 döner', async () => {
    vi.stubEnv('ENABLE_DEV_TEST_CUBE', 'false');

    const response = await POST(request(), routeCtx({}));

    expect(response.status).toBe(404);
    expect(mapModelFindUnique).not.toHaveBeenCalled();
    expect(mapModelUpdate).not.toHaveBeenCalled();
  });

  it('staging işareti flag açıkken endpointi kapalı tutar', async () => {
    vi.stubEnv('APP_ENV', 'staging');

    const response = await POST(request(), routeCtx({}));

    expect(response.status).toBe(404);
    expect(mapModelFindUnique).not.toHaveBeenCalled();
  });
});
