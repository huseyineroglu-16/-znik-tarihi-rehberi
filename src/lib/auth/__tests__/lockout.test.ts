import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: { adminUser: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() } },
}));

import { prisma } from '@/lib/db/prisma';
import {
  LOGIN_LOCK_MINUTES,
  LOGIN_MAX_ATTEMPTS,
  evaluateLockoutState,
  registerFailedLogin,
  resetLoginFailures,
} from '../lockout';

const updateManyMock = vi.mocked(prisma.adminUser.updateMany);
const updateMock = vi.mocked(prisma.adminUser.update);

describe('lockout (auth-domain hesap kilitleme, spec §6.2; L-5 atomik)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateMock.mockResolvedValue({} as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('varsayılan eşik: 5 deneme / 15 dk kilit', () => {
    expect(LOGIN_MAX_ATTEMPTS).toBe(5);
    expect(LOGIN_LOCK_MINUTES).toBe(15);
  });

  it('eşik altında: yalnız atomik increment (tek sorgu, kilit YOK)', async () => {
    updateManyMock.mockResolvedValue({ count: 1 } as never);

    const result = await registerFailedLogin('admin-1');

    expect(result).toEqual({ lockedNow: false });
    expect(updateManyMock).toHaveBeenCalledTimes(1);
    const args = updateManyMock.mock.calls[0]![0];
    expect(args.where).toEqual({
      id: 'admin-1',
      failedLoginCount: { lt: LOGIN_MAX_ATTEMPTS - 1 },
    });
    expect(args.data).toEqual({ failedLoginCount: { increment: 1 } });
  });

  it('eşik-1’e ulaşınca: artış + kilit TEK atomik sorguda (lockedNow)', async () => {
    // Adım 1 (eşik altı koşulu) eşleşmez → count 0; adım 2 kilidi set eder.
    updateManyMock
      .mockResolvedValueOnce({ count: 0 } as never) // increment adımı
      .mockResolvedValueOnce({ count: 1 } as never); // lock adımı

    const result = await registerFailedLogin('admin-1');

    expect(result).toEqual({ lockedNow: true });
    expect(updateManyMock).toHaveBeenCalledTimes(2);
    const lockArgs = updateManyMock.mock.calls[1]![0];
    expect(lockArgs.where).toMatchObject({
      id: 'admin-1',
      failedLoginCount: { gte: LOGIN_MAX_ATTEMPTS - 1 },
      OR: [{ lockedUntil: null }, { lockedUntil: { lte: expect.any(Date) } }],
    });
    expect(lockArgs.data).toEqual({
      failedLoginCount: { increment: 1 },
      lockedUntil: expect.any(Date),
    });
    const lockedUntil = (lockArgs.data as { lockedUntil: Date }).lockedUntil;
    expect(lockedUntil.getTime()).toBeGreaterThan(Date.now());
    expect(lockedUntil.getTime()).toBeLessThanOrEqual(
      Date.now() + LOGIN_LOCK_MINUTES * 60_000,
    );
  });

  it('zaten kilitli hesap: lock adımı eşleşmez → lockedNow false (kilit uzatılmaz)', async () => {
    updateManyMock
      .mockResolvedValueOnce({ count: 0 } as never)
      .mockResolvedValueOnce({ count: 0 } as never);

    const result = await registerFailedLogin('admin-1');
    expect(result).toEqual({ lockedNow: false });
  });

  it('kilit süresi dolmuşsa evaluateLockoutState kilidi açık sayar', () => {
    const state = evaluateLockoutState(5, new Date(Date.now() - 1000));
    expect(state.isLocked).toBe(false);
  });

  it('aktif kilit: lockedUntil gelecekte → isLocked', () => {
    const state = evaluateLockoutState(5, new Date(Date.now() + 60_000));
    expect(state.isLocked).toBe(true);
  });

  it('başarılı login sayacı ve kilidi sıfırlar', async () => {
    await resetLoginFailures('admin-1');
    expect(updateMock).toHaveBeenCalledWith({
      where: { id: 'admin-1' },
      data: { failedLoginCount: 0, lockedUntil: null },
    });
  });

  it('silinmiş kullanıcı: hiçbir sorgu eşleşmez → no-op (lockedNow false)', async () => {
    updateManyMock.mockResolvedValue({ count: 0 } as never);
    const result = await registerFailedLogin('ghost');
    expect(result).toEqual({ lockedNow: false });
  });
});
