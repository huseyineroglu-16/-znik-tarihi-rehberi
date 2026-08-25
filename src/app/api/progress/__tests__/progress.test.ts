import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findMany: vi.fn(), findFirst: vi.fn() },
    site: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    place: { findFirst: vi.fn(), findMany: vi.fn() },
    userProgress: { create: vi.fn() },
    analyticsEvent: { create: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { POST as progress } from '@/app/api/progress/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const progressCreate = vi.mocked(prisma.userProgress.create);
const cityFindFirst = vi.mocked(prisma.city.findFirst);
const siteFindFirst = vi.mocked(prisma.site.findFirst);

const ROUTE_CTX = { params: Promise.resolve({} as Record<string, string>) };
const UUID = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';

function post(body: unknown, ip?: string): Promise<Response> {
  return progress(
    new NextRequest('http://localhost/api/progress', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(ip ? { 'x-forwarded-for': ip } : {}),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    ROUTE_CTX,
  ) as Promise<Response>;
}

describe('POST /api/progress (spec §8.3, §7.11)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    vi.unstubAllEnvs();
    progressCreate.mockResolvedValue({} as never);
  });

  it('happy path: geçerli anonymousId + visited → 201', async () => {
    const response = await post({ anonymousId: UUID, visited: true, source: 'qr' });
    expect(response.status).toBe(201);
    expect(progressCreate).toHaveBeenCalledTimes(1);
    const data = progressCreate.mock.calls[0]![0].data;
    expect(data.anonymousId).toBe(UUID);
    expect(data.visited).toBe(true);
    // Konum saklanmaz (§7.11).
    expect(JSON.stringify(data)).not.toMatch(/lat|lng|location/i);
  });

  it('geçersiz anonymousId → 400 (§7.11 UUID zorunlu)', async () => {
    expect((await post({ anonymousId: 'admin@iznik.test', visited: true })).status).toBe(400);
    expect((await post({ anonymousId: 'device-123', visited: true })).status).toBe(400);
    expect((await post({ visited: true })).status).toBe(400);
  });

  it('bilinmeyen alan → 400 (§8.5)', async () => {
    const response = await post({ anonymousId: UUID, email: 'a@b.c' });
    expect(response.status).toBe(400);
  });

  it('favorites şema ihlali → 400', async () => {
    expect(
      (await post({ anonymousId: UUID, favorites: { siteSlugs: 'not-array' } })).status,
    ).toBe(400);
    expect(
      (await post({ anonymousId: UUID, favorites: { unknownKey: ['a'] } })).status,
    ).toBe(400);
    expect(
      (await post({ anonymousId: UUID, favorites: { siteSlugs: ['BAD SLUG'] } })).status,
    ).toBe(400);
  });

  it('settings içinde PII anahtar adı → 400 (§7.11/§16.4)', async () => {
    const response = await post({
      anonymousId: UUID,
      settings: { email: 'user@iznik.test' },
    });
    expect(response.status).toBe(400);
    const response2 = await post({
      anonymousId: UUID,
      settings: { nested: { phone: '532...' } },
    });
    expect(response2.status).toBe(400);
  });

  it('site referansı yalnızca published içerikten çözülür (draft sızma yok)', async () => {
    cityFindFirst.mockResolvedValue({
      id: 'city-1',
      slug: 'iznik',
      supportedLangs: ['tr'],
      defaultLang: 'tr',
    } as never);
    siteFindFirst.mockResolvedValue(null as never); // draft/unpublished → null

    const response = await post({
      anonymousId: UUID,
      citySlug: 'iznik',
      siteSlug: 'gizli-eser',
    });
    expect(response.status).toBe(404);
    expect((siteFindFirst.mock.calls[0]![0] as { where: unknown }).where).toMatchObject({
      published: true,
      deletedAt: null,
      slug: 'gizli-eser',
    });
  });

  it('rate limit: anonymousId+IP anahtarıyla 429 (§8.5)', async () => {
    vi.stubEnv('RATE_LIMIT_PROGRESS_PER_MIN', '2');
    vi.stubEnv('RATE_LIMIT_TRUST_PROXY', 'true');
    const body = { anonymousId: UUID, visited: true };

    expect((await post(body, '1.2.3.4')).status).toBe(201);
    expect((await post(body, '1.2.3.4')).status).toBe(201);
    const blocked = await post(body, '1.2.3.4');
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).not.toBeNull();
    // Farklı anon kimlik etkilenmez.
    expect(
      (await post({ ...body, anonymousId: 'b1b2c3d4-e5f6-7890-abcd-ef1234567890' }, '1.2.3.4')).status,
    ).toBe(201);
  });

  it('dev payload → 413', async () => {
    const response = await post(
      JSON.stringify({ anonymousId: UUID, settings: { big: 'x'.repeat(20_000) } }),
    );
    expect(response.status).toBe(413);
  });
});
