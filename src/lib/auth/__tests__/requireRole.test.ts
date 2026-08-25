import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    adminSession: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { issueCsrfToken } from '../csrf';
import { requireRole, requireCityAccess } from '../requireRole';
import { ADMIN_SESSION_COOKIE, hashSessionToken } from '../session';

const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);
const auditCreate = vi.mocked(prisma.auditLog.create);

const CSRF_TOKEN = issueCsrfToken();

function makeRequest(overrides: {
  method?: string;
  token?: string | null;
  csrfCookie?: string;
  csrfHeader?: string;
} = {}) {
  const method = overrides.method ?? 'POST';
  const headers: Record<string, string> = {};
  if (overrides.csrfHeader) headers['x-csrf-token'] = overrides.csrfHeader;
  if (overrides.token === null) headers.cookie = '';
  else if (overrides.token)
    headers.cookie = `${ADMIN_SESSION_COOKIE}=${overrides.token}`;
  if (overrides.csrfCookie)
    headers.cookie = `${headers.cookie ?? ''}; iznik_admin_csrf=${overrides.csrfCookie}`;
  return {
    method,
    headers: {
      get(name: string) {
        return headers[name.toLowerCase()] ?? null;
      },
    },
    cookies: {
      get(name: string) {
        const match = headers.cookie
          ?.split(';')
          .map((c) => c.trim())
          .find((c) => c.startsWith(`${name}=`));
        return match ? { value: match.slice(name.length + 1) } : undefined;
      },
    },
  };
}

function mockValidSession(role: string) {
  const now = Date.now();
  sessionFindUnique.mockResolvedValue({
    id: 'session-1',
    adminUserId: 'admin-1',
    tokenHash: hashSessionToken('valid'),
    idleExpiresAt: new Date(now + 10 * 60_000),
    absoluteExpiresAt: new Date(now + 7 * 3_600_000),
    revokedAt: null,
    ipAddress: null,
    userAgent: null,
    createdAt: new Date(now),
    adminUser: {
      id: 'admin-1',
      email: 'admin@iznik.test',
      name: 'Admin',
      role,
      isActive: true,
      mfaEnabled: true,
      mfaEnforced: true,
    },
  } as never);
  sessionUpdate.mockResolvedValue({} as never);
}

const auditCalls = () =>
  auditCreate.mock.calls.map((c) => c[0].data as { action: string; result: string });

describe('requireRole (kanonik yetki primitifi, spec §5.2/§6.3/§6.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auditCreate.mockResolvedValue({} as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('oturumsuz istek → 401 + failed_authorization audit', async () => {
    sessionFindUnique.mockResolvedValue(null as never);

    const result = await requireRole(makeRequest({ token: 'unknown' }), ['SUPER_ADMIN']);

    expect(result).toEqual({ ok: false, status: 401, code: 'UNAUTHENTICATED' });
    expect(auditCalls()).toContainEqual(
      expect.objectContaining({
        action: AUDIT_ACTIONS.FAILED_AUTHORIZATION,
        result: 'failure',
      }),
    );
  });

  it('cookie yok → 401', async () => {
    const result = await requireRole(makeRequest({ token: null }), ['VIEWER']);
    expect(result).toEqual({ ok: false, status: 401, code: 'UNAUTHENTICATED' });
  });

  it('yetkisiz rol → 403 (default deny) + audit', async () => {
    mockValidSession('VIEWER');

    const result = await requireRole(makeRequest({ token: 'valid' }), [
      'SUPER_ADMIN',
      'CONTENT_ADMIN',
    ]);

    expect(result).toEqual({ ok: false, status: 403, code: 'FORBIDDEN_ROLE' });
    expect(auditCalls()[0]).toMatchObject({
      action: 'failed_authorization',
      result: 'failure',
    });
  });

  it('izinli rol → ok; session kullanıcıyı taşır', async () => {
    mockValidSession('CONTENT_ADMIN');

    const result = await requireRole(makeRequest({ token: 'valid' }), [
      'SUPER_ADMIN',
      'CONTENT_ADMIN',
    ]);

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.session.user.role).toBe('CONTENT_ADMIN');
  });

  it('mutasyon: CSRF\'siz POST → 403 CSRF_FAILED', async () => {
    mockValidSession('SUPER_ADMIN');

    const result = await requireRole(
      makeRequest({ token: 'valid', method: 'POST' }),
      ['SUPER_ADMIN'],
      { mutation: true },
    );

    expect(result).toEqual({ ok: false, status: 403, code: 'CSRF_FAILED' });
  });

  it('mutasyon: geçerli double-submit + HMAC → ok', async () => {
    mockValidSession('SUPER_ADMIN');

    const result = await requireRole(
      makeRequest({
        token: 'valid',
        method: 'PATCH',
        csrfCookie: CSRF_TOKEN,
        csrfHeader: CSRF_TOKEN,
      }),
      ['SUPER_ADMIN'],
      { mutation: true },
    );

    expect(result.ok).toBe(true);
  });

  it('GET muafiyeti: mutation:true olsa bile GET CSRF kontrolünden geçer', async () => {
    mockValidSession('ANALYST');

    const result = await requireRole(
      makeRequest({ token: 'valid', method: 'GET' }),
      ['ANALYST'],
      { mutation: true },
    );

    expect(result.ok).toBe(true);
  });

  it('cityAccess: kaydı olmayan CONTENT_ADMIN → 403 FORBIDDEN_CITY', async () => {
    mockValidSession('CONTENT_ADMIN');
    cityAccessFindUnique.mockResolvedValue(null as never);

    const result = await requireRole(makeRequest({ token: 'valid' }), ['CONTENT_ADMIN'], {
      cityId: 'city-bursa',
    });

    expect(result).toEqual({ ok: false, status: 403, code: 'FORBIDDEN_CITY' });
    expect(auditCalls()[0]).toMatchObject({ action: 'failed_authorization' });
  });

  it('cityAccess: kaydı olan rol → ok', async () => {
    mockValidSession('CONTENT_ADMIN');
    cityAccessFindUnique.mockResolvedValue({ cityId: 'city-iznik' } as never);

    const result = await requireRole(makeRequest({ token: 'valid' }), ['CONTENT_ADMIN'], {
      cityId: 'city-iznik',
    });

    expect(result.ok).toBe(true);
    expect(cityAccessFindUnique).toHaveBeenCalledWith({
      where: { adminUserId_cityId: { adminUserId: 'admin-1', cityId: 'city-iznik' } },
      select: { cityId: true },
    });
  });

  it('requireCityAccess: SUPER_ADMIN her şehre erişir (DB sorgusu yok)', async () => {
    expect(await requireCityAccess('admin-1', 'SUPER_ADMIN', 'any-city')).toBe(true);
    expect(cityAccessFindUnique).not.toHaveBeenCalled();
  });

  it('audit yazımı başarısız olsa DAHİ istek reddedilir (fail-closed)', async () => {
    sessionFindUnique.mockResolvedValue(null as never);
    auditCreate.mockRejectedValue(new Error('db down'));

    const result = await requireRole(makeRequest({ token: 'x' }), ['SUPER_ADMIN']);

    // Audit hatası yetkiyi AÇMAZ — 401 korunur.
    expect(result.ok).toBe(false);
  });
});
