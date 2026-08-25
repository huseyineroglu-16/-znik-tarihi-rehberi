import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    analyticsEvent: { count: vi.fn(), groupBy: vi.fn() },
    adminSession: { findUnique: vi.fn(), update: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn(), findMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { GET as summary } from '@/app/api/admin/analytics/summary/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import {
  buildSessionRecord,
  makeAdminGetRequest,
} from '../../__tests__/helpers';

const eventCount = vi.mocked(prisma.analyticsEvent.count);
const eventGroupBy = vi.mocked(prisma.analyticsEvent.groupBy);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const accessFindMany = vi.mocked(prisma.adminUserCityAccess.findMany);

const CITY_ID = '11111111-1111-4111-8111-111111111111';

describe('GET /api/admin/analytics/summary (spec §8.4, §5.4, §16.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'ANALYST' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    accessFindMany.mockResolvedValue([{ cityId: CITY_ID }] as never);
    eventCount.mockResolvedValue(120 as never);
    eventGroupBy.mockImplementation(((args: unknown) => {
      const { by } = args as { by: string[] };
      if (by[0] === 'eventName') {
        return Promise.resolve([
          { eventName: 'page_view', _count: { _all: 70 } },
          { eventName: 'sponsor_viewed', _count: { _all: 30 } },
          { eventName: 'sponsor_clicked', _count: { _all: 20 } },
        ]);
      }
      // anonymousId grupları: 5 farklı ziyaretçi
      return Promise.resolve(
        Array.from({ length: 5 }, (_, i) => ({
          anonymousId: `visitor-${i}`,
          _count: { _all: 24 },
        })),
      );
    }) as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('ANALYST özeti görür — agregasyonlar doğru, PII YOK', async () => {
    const response = await summary(
      makeAdminGetRequest('/api/admin/analytics/summary'),
      { params: Promise.resolve({}) },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      totals: { events: number; uniqueVisitors: number };
      byEventName: Array<{ event: string; count: number }>;
      sponsor: { events: number };
      cityScope: string;
    };
    expect(body.totals.events).toBe(120);
    expect(body.totals.uniqueVisitors).toBe(5); // küme kardinalitesi
    expect(body.sponsor.events).toBe(50); // 30 + 20
    expect(body.cityScope).toBe('accessible-cities');

    // §16.4: anonymousId DEĞERLERİ yanıtta YOK
    const raw = JSON.stringify(body);
    expect(raw).not.toContain('visitor-0');
    expect(raw).not.toContain('anonymousId');
  });

  it('EDITOR → 403 (read-only rol matrisi dışı)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const response = await summary(
      makeAdminGetRequest('/api/admin/analytics/summary'),
      { params: Promise.resolve({}) },
    );
    expect(response.status).toBe(403);
  });

  it('oturumsuz → 401', async () => {
    const response = await summary(
      makeAdminGetRequest('/api/admin/analytics/summary', { session: false }),
      { params: Promise.resolve({}) },
    );
    expect(response.status).toBe(401);
  });

  it('days bound: 0 → 400; 91 → 400; abc → 400', async () => {
    for (const days of ['0', '91', 'abc']) {
      const response = await summary(
        makeAdminGetRequest(`/api/admin/analytics/summary?days=${days}`),
        { params: Promise.resolve({}) },
      );
      expect(response.status).toBe(400);
    }
  });

  it('bilinmeyen query parametresi → 400', async () => {
    const response = await summary(
      makeAdminGetRequest('/api/admin/analytics/summary?visitor=secret'),
      { params: Promise.resolve({}) },
    );
    expect(response.status).toBe(400);
  });

  it('erişim dışı explicit cityId → 403 FORBIDDEN_CITY', async () => {
    const response = await summary(
      makeAdminGetRequest(
        '/api/admin/analytics/summary?cityId=99999999-9999-4999-8999-999999999999',
      ),
      { params: Promise.resolve({}) },
    );
    expect(response.status).toBe(403);
  });

  it('erişimli explicit cityId → where′e tek şehir işlenir', async () => {
    const response = await summary(
      makeAdminGetRequest(`/api/admin/analytics/summary?cityId=${CITY_ID}`),
      { params: Promise.resolve({}) },
    );
    expect(response.status).toBe(200);
    const where = eventCount.mock.calls[0]![0]!.where as Record<string, unknown>;
    expect(where.cityId).toBe(CITY_ID);
  });

  it('SUPER_ADMIN cityAccess sorgusu olmadan global özet', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SUPER_ADMIN' }) as never);
    const response = await summary(
      makeAdminGetRequest('/api/admin/analytics/summary'),
      { params: Promise.resolve({}) },
    );
    expect(response.status).toBe(200);
    expect(accessFindMany).not.toHaveBeenCalled();
    const body = (await response.json()) as { cityScope: string };
    expect(body.cityScope).toBe('all');
  });
});
