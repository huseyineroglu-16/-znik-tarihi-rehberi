import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: { auditLog: { create: vi.fn() } },
}));

import { prisma } from '@/lib/db/prisma';
import { AUDIT_ACTIONS, isAuditAction } from '../events';
import { writeAuditLog } from '../writeAuditLog';

const createMock = vi.mocked(prisma.auditLog.create);

describe('writeAuditLog', () => {
  beforeEach(() => {
    createMock.mockReset();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('happy path: §7.12 alanlarıyla auditLog.create çağrılır', async () => {
    createMock.mockResolvedValue({} as never);

    const result = await writeAuditLog({
      actorId: 'admin-1',
      action: AUDIT_ACTIONS.UPDATE,
      entityType: 'place',
      entityId: 'place-9',
      cityId: 'city-iznik',
      beforeData: { title: 'eski' },
      afterData: { title: 'yeni' },
      ipAddress: '203.0.113.9',
      userAgent: 'vitest',
      requestId: 'req-1',
      result: 'success',
    });

    expect(result).toEqual({ ok: true });
    expect(createMock).toHaveBeenCalledTimes(1);
    expect(createMock).toHaveBeenCalledWith({
      data: {
        actorId: 'admin-1',
        action: 'update',
        entityType: 'place',
        entityId: 'place-9',
        cityId: 'city-iznik',
        beforeData: { title: 'eski' },
        afterData: { title: 'yeni' },
        ipAddress: '203.0.113.9',
        userAgent: 'vitest',
        requestId: 'req-1',
        result: 'success',
      },
    });
  });

  it('beforeData içindeki secret DB’ye ulaşmadan redakte edilir', async () => {
    createMock.mockResolvedValue({} as never);

    await writeAuditLog({
      action: AUDIT_ACTIONS.LOGIN,
      entityType: 'admin_user',
      beforeData: { password: 'pw-123', nested: { token: 'tok-SECRET-987' } },
      result: 'failure',
    });

    const payload = JSON.stringify(createMock.mock.calls[0]);
    expect(payload).not.toContain('pw-123');
    expect(payload).not.toContain('tok-SECRET-987');
    expect(payload).toContain('[REDACTED]');
  });

  it('bilinmeyen action reddedilir (fail-closed) ve DB’ye yazılmaz', async () => {
    const result = await writeAuditLog({
      action: 'login_failed' as never, // alias YOK — kanonik dışı
      entityType: 'admin_user',
      result: 'failure',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('AUDIT_INPUT_INVALID');
    expect(createMock).not.toHaveBeenCalled();
  });

  it('geçersiz result reddedilir', async () => {
    const result = await writeAuditLog({
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'place',
      result: 'maybe' as never,
    });
    expect(result.ok).toBe(false);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('boş entityType reddedilir', async () => {
    const result = await writeAuditLog({
      action: AUDIT_ACTIONS.DELETE,
      entityType: '',
      result: 'success',
    });
    expect(result.ok).toBe(false);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('DB hatasında generic hata döner (çağırana iç detay sızmaz)', async () => {
    createMock.mockRejectedValue(
      new Error('connect ECONNREFUSED 127.0.0.1:5432 SECRET_LEAK'),
    );
    const consoleSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    const result = await writeAuditLog({
      action: AUDIT_ACTIONS.PUBLISH,
      entityType: 'place',
      result: 'success',
    });

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'AUDIT_WRITE_FAILED',
        message: 'Audit log could not be persisted.',
      },
    });
    // İç hata sunucu log'una düşer (operasyonel görünürlük)
    expect(consoleSpy).toHaveBeenCalled();
  });

  it('AUDIT_ACTIONS kanonik isim seti (alias yok)', () => {
    expect(Object.values(AUDIT_ACTIONS).sort()).toEqual(
      [
        'create',
        'delete',
        'failed_authorization',
        'failed_login',
        'file_upload',
        'login',
        'logout',
        'password_reset',
        'publish',
        'rate_limit_block',
        'role_change',
        'security_scan_failure',
        'setting_change',
        'sponsorship_change',
        'unpublish',
        'update',
      ].sort(),
    );
    expect(isAuditAction('login')).toBe(true);
    expect(isAuditAction('login_failed')).toBe(false); // alias YASAK
  });
});
