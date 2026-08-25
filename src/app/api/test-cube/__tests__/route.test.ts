import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findFirst: vi.fn() },
    mapModel3D: { create: vi.fn(), delete: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { NextRequest } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { POST } from '@/app/api/test-cube/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import { setMalwareScannerForTests } from '@/lib/upload/malware-scan';
import { setUploadStorageForTests } from '@/lib/upload/storage';
import { MemoryStorage, makeScanner } from '@/lib/upload/__tests__/helpers';
import { routeCtx } from '@/app/api/admin/__tests__/helpers';

const cityFindFirst = vi.mocked(prisma.city.findFirst);
const create = vi.mocked(prisma.mapModel3D.create);
const auditCreate = vi.mocked(prisma.auditLog.create);

const ROUTE_CTX = routeCtx({});

/** Varsayılan konum sözleşmesi (route.ts DEFAULT_LAT/DEFAULT_LNG). */
const EXPECTED_DEFAULT_LAT = 40.42930078757143;
const EXPECTED_DEFAULT_LNG = 29.720230088519322;

function makeRequest(
  body: Record<string, unknown>,
  url = 'http://localhost/api/test-cube',
): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/test-cube — default koordinatlar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    setUploadStorageForTests(new MemoryStorage());
    setMalwareScannerForTests(makeScanner('CLEAN'));
    auditCreate.mockResolvedValue({} as never);
    cityFindFirst.mockResolvedValue({ id: 'city-1' } as never);
    create.mockResolvedValue({ id: 'mm-1' } as never);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    setUploadStorageForTests(undefined);
    setMalwareScannerForTests(undefined);
  });

  it('lat/lng verilmeyince DEFAULT_LAT/DEFAULT_LNG ile kayıt oluşturulur', async () => {
    const response = await POST(makeRequest({ citySlug: 'iznik' }), ROUTE_CTX);

    expect(response.status).toBe(201);
    expect(create).toHaveBeenCalledTimes(1);
    const data = create.mock.calls[0]![0].data as Record<string, unknown>;
    expect(data.lat).toBe(EXPECTED_DEFAULT_LAT);
    expect(data.lng).toBe(EXPECTED_DEFAULT_LNG);
    // Değişmeyen güvenlik sözleşmeleri: karantina + published=false
    expect(data.published).toBe(false);
    expect(data.moderationStatus).toBe('PENDING');
  });

  it('explicit flag kapalıysa güvenli 404 döner ve DB/storage çalışmaz', async () => {
    vi.stubEnv('ENABLE_DEV_TEST_CUBE', 'false');

    const response = await POST(makeRequest({ citySlug: 'iznik' }), ROUTE_CTX);

    expect(response.status).toBe(404);
    expect(cityFindFirst).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('staging işaretliyse flag ve localhost olsa bile güvenli 404 döner', async () => {
    vi.stubEnv('APP_ENV', 'staging');

    const response = await POST(makeRequest({ citySlug: 'iznik' }), ROUTE_CTX);

    expect(response.status).toBe(404);
    expect(cityFindFirst).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('flag açıkken loopback dışı istek güvenli 404 döner', async () => {
    const response = await POST(
      makeRequest({ citySlug: 'iznik' }, 'https://app.example.test/api/test-cube'),
      ROUTE_CTX,
    );

    expect(response.status).toBe(404);
    expect(cityFindFirst).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('production guard flag açıksa da 404 döner', async () => {
    vi.stubEnv('NODE_ENV', 'production');

    const response = await POST(makeRequest({ citySlug: 'iznik' }), ROUTE_CTX);

    expect(response.status).toBe(404);
    expect(cityFindFirst).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});
