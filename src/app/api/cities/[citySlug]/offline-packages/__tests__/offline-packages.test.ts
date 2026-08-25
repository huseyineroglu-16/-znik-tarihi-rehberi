import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findFirst: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { GET as listPackages } from '@/app/api/cities/[citySlug]/offline-packages/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const cityFindFirst = vi.mocked(prisma.city.findFirst);

function get(citySlug: string): Promise<Response> {
  const request = new NextRequest(
    `http://localhost/api/cities/${citySlug}/offline-packages`,
    { method: 'GET' },
  );
  return listPackages(request, {
    params: Promise.resolve({ citySlug }),
  }) as Promise<Response>;
}

describe('GET /api/cities/{citySlug}/offline-packages (spec §14.3 tüketim)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    cityFindFirst.mockResolvedValue(null);
  });

  it('POZİTİF: published şehir → paket listesi sözleşmesi (Faz 8 öncesi boş)', async () => {
    cityFindFirst.mockResolvedValue({
      id: 'c1',
      slug: 'iznik',
      published: true,
    } as never);
    const response = await get('iznik');
    expect(response.status).toBe(200);
    const body = (await response.json()) as { packages: unknown[] };
    expect(Array.isArray(body.packages)).toBe(true);
    // Kanonik published where kullanımı
    expect(cityFindFirst.mock.calls[0]![0]).toMatchObject({
      where: { slug: 'iznik', published: true },
    });
  });

  it('NEGATİF: unpublished/olmayan şehir → 404 (varlık sızdırma yok)', async () => {
    cityFindFirst.mockResolvedValue(null);
    expect((await get('iznik')).status).toBe(404);
  });

  it('NEGATİF: geçersiz slug biçimi → 400', async () => {
    expect((await get('INVALID_SLUG!')).status).toBe(400);
  });
});
