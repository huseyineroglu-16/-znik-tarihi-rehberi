import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    adminUser: { findUnique: vi.fn(), update: vi.fn() },
    adminSession: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { POST as login } from '@/app/api/admin/auth/login/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const auditCreate = vi.mocked(prisma.auditLog.create);
const userFindUnique = vi.mocked(prisma.adminUser.findUnique);

const ROUTE_CTX = { params: Promise.resolve({} as Record<string, string>) };

function post(): Promise<Response> {
  return login(
    new NextRequest('http://localhost/api/admin/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'admin@iznik.test', password: 'yanlis-parola-1' }),
    }),
    ROUTE_CTX,
  ) as Promise<Response>;
}

describe('POST /api/admin/auth/login — genel rate-limit İKİNCİ KATMANI (spec §8.5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    vi.unstubAllEnvs();
    auditCreate.mockResolvedValue({} as never);
    userFindUnique.mockResolvedValue(null as never);
  });

  it('çok sıkı IP limiti: aşım → 429 + RATE_LIMIT_BLOCK audit (§17.1)', async () => {
    vi.stubEnv('RATE_LIMIT_ADMIN_LOGIN_PER_15MIN', '3');

    expect((await post()).status).toBe(401); // generic 401 (kullanıcı yok)
    expect((await post()).status).toBe(401);
    expect((await post()).status).toBe(401);

    const blocked = await post();
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);

    const actions = auditCreate.mock.calls.map(
      (c) => (c[0].data as { action: string; result: string }).action,
    );
    expect(actions).toContain('rate_limit_block');
  });

  it('429 bloğu lockout sayacından BAĞIMSIZ çalışır (katman ayrımı)', async () => {
    vi.stubEnv('RATE_LIMIT_ADMIN_LOGIN_PER_15MIN', '1');
    expect((await post()).status).toBe(401);
    // userUpdate çağrılmadı: rate-limit katmanı auth-domain lockout'a dokunmaz.
    expect(prisma.adminUser.update).not.toHaveBeenCalled();
    expect((await post()).status).toBe(429);
  });
});
