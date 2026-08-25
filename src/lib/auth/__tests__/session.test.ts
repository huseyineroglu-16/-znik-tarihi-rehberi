import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    adminSession: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));

import { prisma } from '@/lib/db/prisma';
import {
  ADMIN_SESSION_COOKIE,
  buildSessionCookie,
  createSession,
  generateSessionToken,
  hashSessionToken,
  revokeAllUserSessions,
  revokeSession,
  validateSession,
} from '../session';

const createMock = vi.mocked(prisma.adminSession.create);
const findUniqueMock = vi.mocked(prisma.adminSession.findUnique);
const updateMock = vi.mocked(prisma.adminSession.update);
const updateManyMock = vi.mocked(prisma.adminSession.updateMany);

const ACTIVE_USER = {
  id: 'admin-1',
  email: 'admin@iznik.test',
  name: 'Admin',
  role: 'SUPER_ADMIN' as const,
  isActive: true,
  mfaEnabled: true,
  mfaEnforced: true,
};

function sessionRecord(overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  return {
    id: 'session-1',
    adminUserId: 'admin-1',
    tokenHash: 'irrelevant',
    idleExpiresAt: new Date(now + 10 * 60_000),
    absoluteExpiresAt: new Date(now + 7 * 3_600_000),
    revokedAt: null,
    ipAddress: null,
    userAgent: null,
    createdAt: new Date(now),
    adminUser: ACTIVE_USER,
    ...overrides,
  };
}

describe('session (DB-backed, spec §6.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateMock.mockResolvedValue({} as never);
    updateManyMock.mockResolvedValue({ count: 0 } as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('createSession: 256-bit token üretir, DB\'ye YALNIZCA hash yazar', async () => {
    createMock.mockResolvedValue({ id: 'session-1' } as never);

    const result = await createSession({ adminUserId: 'admin-1' });

    expect(result.token.length).toBeGreaterThanOrEqual(43); // 32 byte base64url
    const written = createMock.mock.calls[0]![0].data as Record<string, unknown>;
    expect(written.tokenHash).toBe(hashSessionToken(result.token));
    expect(JSON.stringify(written)).not.toContain(result.token); // plaintext DB'ye girmez
    expect(written.idleExpiresAt).toBeInstanceOf(Date);
    expect(written.absoluteExpiresAt).toBeInstanceOf(Date);
  });

  it('validateSession happy path: kullanıcı döner, idle kaydırılır (sliding)', async () => {
    const record = sessionRecord();
    findUniqueMock.mockResolvedValue(record as never);

    const result = await validateSession('valid-token');

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.session.user.id).toBe('admin-1');
      expect(result.session.user.role).toBe('SUPER_ADMIN');
    }
    // Sliding renewal: idleExpiresAt güncellenir.
    expect(updateMock).toHaveBeenCalledTimes(1);
    const data = updateMock.mock.calls[0]![0].data as { idleExpiresAt: Date };
    expect(data.idleExpiresAt.getTime()).toBeGreaterThan(
      record.idleExpiresAt.getTime() - 1,
    );
  });

  it('token yok → NO_TOKEN (401 nedeni)', async () => {
    const result = await validateSession(undefined);
    expect(result).toEqual({ ok: false, reason: 'NO_TOKEN' });
    expect(findUniqueMock).not.toHaveBeenCalled();
  });

  it('bilinmeyen token → NOT_FOUND', async () => {
    findUniqueMock.mockResolvedValue(null as never);
    expect(await validateSession('unknown')).toEqual({ ok: false, reason: 'NOT_FOUND' });
  });

  it('revoked oturum → REVOKED', async () => {
    findUniqueMock.mockResolvedValue(
      sessionRecord({ revokedAt: new Date() }) as never,
    );
    expect(await validateSession('revoked')).toEqual({ ok: false, reason: 'REVOKED' });
    expect(updateMock).not.toHaveBeenCalled(); // renewal yapılmaz
  });

  it('idle süresi dolmuş → IDLE_EXPIRED', async () => {
    findUniqueMock.mockResolvedValue(
      sessionRecord({ idleExpiresAt: new Date(Date.now() - 1000) }) as never,
    );
    expect(await validateSession('idle-expired')).toEqual({
      ok: false,
      reason: 'IDLE_EXPIRED',
    });
  });

  it('absolute süresi dolmuş → ABSOLUTE_EXPIRED', async () => {
    findUniqueMock.mockResolvedValue(
      sessionRecord({
        idleExpiresAt: new Date(Date.now() + 60_000),
        absoluteExpiresAt: new Date(Date.now() - 1000),
      }) as never,
    );
    expect(await validateSession('abs-expired')).toEqual({
      ok: false,
      reason: 'ABSOLUTE_EXPIRED',
    });
  });

  it('pasifleştirilmiş admin anında düşer (§5.2/§6.2)', async () => {
    findUniqueMock.mockResolvedValue(
      sessionRecord({
        adminUser: { ...ACTIVE_USER, isActive: false },
      }) as never,
    );
    expect(await validateSession('inactive-user')).toEqual({
      ok: false,
      reason: 'USER_INACTIVE',
    });
  });

  it('MFA durumu sonradan geçersizleşen privileged session revoke edilir ve düşer', async () => {
    findUniqueMock.mockResolvedValue(
      sessionRecord({
        adminUser: { ...ACTIVE_USER, mfaEnabled: false, mfaEnforced: true },
      }) as never,
    );

    expect(await validateSession('mfa-disabled')).toEqual({
      ok: false,
      reason: 'MFA_REQUIRED',
    });
    expect(updateManyMock).toHaveBeenCalledWith({
      where: { tokenHash: hashSessionToken('mfa-disabled'), revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('VIEWER için mevcut MFA opt-in politikası korunur', async () => {
    findUniqueMock.mockResolvedValue(
      sessionRecord({
        adminUser: { ...ACTIVE_USER, role: 'VIEWER', mfaEnabled: false, mfaEnforced: false },
      }) as never,
    );

    const result = await validateSession('viewer-session');

    expect(result.ok).toBe(true);
  });

  it('sliding renewal absolute sınırını AŞAMAZ', async () => {
    const absolute = new Date(Date.now() + 60_000); // 1 dk sonra bitiyor
    findUniqueMock.mockResolvedValue(
      sessionRecord({ absoluteExpiresAt: absolute }) as never,
    );
    await validateSession('near-absolute');
    const data = updateMock.mock.calls[0]![0].data as { idleExpiresAt: Date };
    expect(data.idleExpiresAt.getTime()).toBe(absolute.getTime());
  });

  it('revokeSession: hash üzerinden revokedAt set eder', async () => {
    await revokeSession('token-to-revoke');
    const args = updateManyMock.mock.calls[0]![0] as {
      where: { tokenHash: string };
      data: { revokedAt: Date };
    };
    expect(args.where.tokenHash).toBe(hashSessionToken('token-to-revoke'));
    expect(args.data.revokedAt).toBeInstanceOf(Date);
  });

  it('revokeAllUserSessions: kullanıcının tüm aktif oturumları', async () => {
    await revokeAllUserSessions('admin-1');
    const args = updateManyMock.mock.calls[0]![0];
    expect(args.where).toEqual({ adminUserId: 'admin-1', revokedAt: null });
  });

  it('cookie attribute: HttpOnly + SameSite=Lax + Secure(prod koşulunda)', () => {
    const cookie = buildSessionCookie('tok', new Date());
    expect(cookie.name).toBe(ADMIN_SESSION_COOKIE);
    expect(cookie.name).toBe('iznik_admin_session');
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('lax');
    expect(cookie.path).toBe('/');
  });

  it('token üretimi entropi: iki token farklı', () => {
    expect(generateSessionToken()).not.toBe(generateSessionToken());
  });
});
