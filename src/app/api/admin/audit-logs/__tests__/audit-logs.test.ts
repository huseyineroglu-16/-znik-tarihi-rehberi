import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    auditLog: { findMany: vi.fn(), count: vi.fn() },
    adminSession: { findUnique: vi.fn(), update: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { GET as auditLogs } from '@/app/api/admin/audit-logs/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import { buildSessionRecord, makeAdminGetRequest } from '../../__tests__/helpers';

const logFindMany = vi.mocked(prisma.auditLog.findMany);
const logCount = vi.mocked(prisma.auditLog.count);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);

const CTX = { params: Promise.resolve({}) };

describe('GET /api/admin/audit-logs (spec §8.4 "privileged role")', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SUPER_ADMIN' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    logFindMany.mockResolvedValue([] as never);
    logCount.mockResolvedValue(0 as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('SUPER_ADMIN listeyi görür + pagination', async () => {
    logFindMany.mockResolvedValue([
      { id: 'log-1', action: 'create', entityType: 'site', result: 'success' },
    ] as never);
    logCount.mockResolvedValue(1 as never);
    const response = await auditLogs(makeAdminGetRequest('/api/admin/audit-logs'), CTX);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      logs: Array<{ action: string }>;
      pagination: { total: number };
    };
    expect(body.logs).toHaveLength(1);
    expect(body.pagination.total).toBe(1);
  });

  it('ANALYST → 403 (yalnız SUPER_ADMIN)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'ANALYST' }) as never);
    const response = await auditLogs(makeAdminGetRequest('/api/admin/audit-logs'), CTX);
    expect(response.status).toBe(403);
    expect(logFindMany).not.toHaveBeenCalled();
  });

  it('oturumsuz → 401', async () => {
    const response = await auditLogs(
      makeAdminGetRequest('/api/admin/audit-logs', { session: false }),
      CTX,
    );
    expect(response.status).toBe(401);
  });

  it('geçerli action filtresi where′e işlenir', async () => {
    const response = await auditLogs(
      makeAdminGetRequest('/api/admin/audit-logs?action=sponsorship_change'),
      CTX,
    );
    expect(response.status).toBe(200);
    const where = logFindMany.mock.calls[0]![0]!.where as Record<string, unknown>;
    expect(where.action).toBe('sponsorship_change');
  });

  it('kanonik olmayan action → 400 (whitelist)', async () => {
    const response = await auditLogs(
      makeAdminGetRequest('/api/admin/audit-logs?action=arbitrary_injection'),
      CTX,
    );
    expect(response.status).toBe(400);
  });

  it('geçersiz result → 400; geçerli result işlenir', async () => {
    const invalidResponse = await auditLogs(
      makeAdminGetRequest('/api/admin/audit-logs?result=maybe'),
      CTX,
    );
    expect(invalidResponse.status).toBe(400);

    const validResponse = await auditLogs(
      makeAdminGetRequest('/api/admin/audit-logs?result=failure'),
      CTX,
    );
    expect(validResponse.status).toBe(200);
    const where = logFindMany.mock.calls[0]![0]!.where as Record<string, unknown>;
    expect(where.result).toBe('failure');
  });

  it('entityType desen dışı → 400', async () => {
    const response = await auditLogs(
      makeAdminGetRequest('/api/admin/audit-logs?entityType=Bad;Type'),
      CTX,
    );
    expect(response.status).toBe(400);
  });

  it('entityId UUID değil → 400', async () => {
    const response = await auditLogs(
      makeAdminGetRequest('/api/admin/audit-logs?entityId=not-a-uuid'),
      CTX,
    );
    expect(response.status).toBe(400);
  });

  it('bilinmeyen query parametresi → 400', async () => {
    const response = await auditLogs(
      makeAdminGetRequest('/api/admin/audit-logs?orderBy=evil'),
      CTX,
    );
    expect(response.status).toBe(400);
  });

  it('pageSize > 100 CLAMP (kanonik validatePagination)', async () => {
    const response = await auditLogs(
      makeAdminGetRequest('/api/admin/audit-logs?pageSize=5000'),
      CTX,
    );
    expect(response.status).toBe(200);
    const query = logFindMany.mock.calls[0]![0]!;
    expect(query.take).toBe(100);
  });
});
