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
import { POST as analyticsEvent } from '@/app/api/analytics/event/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const eventCreate = vi.mocked(prisma.analyticsEvent.create);
const cityFindFirst = vi.mocked(prisma.city.findFirst);

const ROUTE_CTX = { params: Promise.resolve({} as Record<string, string>) };
const UUID = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';

function post(body: unknown): Promise<Response> {
  return analyticsEvent(
    new NextRequest('http://localhost/api/analytics/event', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    ROUTE_CTX,
  ) as Promise<Response>;
}

describe('POST /api/analytics/event (spec §8.3, §12.11, §16.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    eventCreate.mockResolvedValue({} as never);
    cityFindFirst.mockResolvedValue(null as never);
  });

  it('happy path: sponsor eventi geçerli §12.11 payload ile → 202', async () => {
    const response = await post({
      anonymousId: UUID,
      event: 'sponsor_viewed',
      payload: {
        placeId: 'place-1',
        sponsorshipId: 'sp-1',
        campaign: 'summer-2026',
        distanceMeters: 250,
        position: 1,
        citySlug: 'iznik',
        lang: 'tr',
      },
    });
    expect(response.status).toBe(202);
    const data = eventCreate.mock.calls[0]![0].data;
    expect(data.eventName).toBe('sponsor_viewed');
    expect(data.anonymousId).toBe(UUID);
  });

  it('bilinmeyen event adı → 400 (whitelist)', async () => {
    const response = await post({ anonymousId: UUID, event: 'arbitrary_event' });
    expect(response.status).toBe(400);
  });

  it('PII anahtar adı taşıyan payload → RED (§12.11/§16.4)', async () => {
    const cases = [
      { email: 'a@b.c' },
      { phone: '5320000000' },
      { username: 'user1' },
      { name: 'Ali' },
      { nested: { email: 'a@b.c' } },
      { location: { lat: 40.4, lng: 29.7 } },
    ];
    for (const payload of cases) {
      const response = await post({
        anonymousId: UUID,
        event: 'page_view',
        payload,
      });
      expect(response.status).toBe(400);
    }
    expect(eventCreate).not.toHaveBeenCalled();
  });

  it('sponsor eventinde §12.11 dışı payload alanı → 400', async () => {
    const response = await post({
      anonymousId: UUID,
      event: 'sponsor_clicked',
      payload: { placeId: 'p1', evil: 'x' },
    });
    expect(response.status).toBe(400);
  });

  it('geçersiz anonymousId → 400; bilinmeyen top-level alan → 400', async () => {
    expect((await post({ anonymousId: 'not-uuid', event: 'page_view' })).status).toBe(400);
    expect(
      (await post({ anonymousId: UUID, event: 'page_view', extra: 1 })).status,
    ).toBe(400);
  });

  it('çok derin payload → 400', async () => {
    const response = await post({
      anonymousId: UUID,
      event: 'page_view',
      payload: { a: { b: { c: { d: { e: 1 } } } } },
    });
    expect(response.status).toBe(400);
  });

  it('rate limit: anonymousId+IP → 429 (§16.4/§8.5)', async () => {
    vi.stubEnv('RATE_LIMIT_ANALYTICS_PER_MIN', '2');
    const body = { anonymousId: UUID, event: 'page_view' };

    expect((await post(body)).status).toBe(202);
    expect((await post(body)).status).toBe(202);
    expect((await post(body)).status).toBe(429);
  });
});
