import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createHash, randomBytes } from 'node:crypto';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    adminUser: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    adminSession: { updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { POST as passwordReset } from '@/app/api/admin/auth/password-reset/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const userFindUnique = vi.mocked(prisma.adminUser.findUnique);
const userUpdate = vi.mocked(prisma.adminUser.update);
const userUpdateMany = vi.mocked(prisma.adminUser.updateMany);
const sessionUpdateMany = vi.mocked(prisma.adminSession.updateMany);
const auditCreate = vi.mocked(prisma.auditLog.create);

const RESET_TOKEN = randomBytes(32).toString('base64url');
const NEW_PASSWORD = 'yeni-cok-gizli-parola';

/** withApiHandler imzası: ikinci argüman route context (params promise). */
const ROUTE_CTX = { params: Promise.resolve({} as Record<string, string>) };

function makeRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/admin/auth/password-reset', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function post(body: unknown): Promise<Response> {
  return passwordReset(makeRequest(body), ROUTE_CTX) as Promise<Response>;
}

const auditEntries = () =>
  auditCreate.mock.calls.map(
    (c) => c[0].data as { action: string; result: string; afterData?: { step?: string } },
  );

describe('POST /api/admin/auth/password-reset (spec §6.2 — tek kullanımlık token; H-1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // 'passwordReset' rate-limit kuralı (H-1) testler arasında sıfırlanır.
    resetRateLimitStoreForTests();
    vi.unstubAllEnvs();
    auditCreate.mockResolvedValue({} as never);
    userUpdate.mockResolvedValue({} as never);
    userUpdateMany.mockResolvedValue({ count: 1 } as never);
    sessionUpdateMany.mockResolvedValue({ count: 0 } as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('talep: kayıtlı kullanıcı → generic 200; token HASH olarak saklanır, yanıtta DÖNMEZ', async () => {
    userFindUnique.mockResolvedValue({ id: 'admin-1', isActive: true } as never);

    const response = await post({ email: 'admin@iznik.test' });
    const body = (await response.json()) as { ok: boolean; token?: string };

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.token).toBeUndefined();
    const data = userUpdate.mock.calls[0]![0].data as {
      passwordResetTokenHash: string;
      passwordResetExpiresAt: Date;
    };
    expect(data.passwordResetTokenHash).toHaveLength(64); // SHA-256 hex
    expect(data.passwordResetExpiresAt.getTime()).toBeGreaterThan(Date.now());
    // Token plaintext audit'e de girmemiş olmalı.
    const auditPayload = JSON.stringify(auditCreate.mock.calls);
    expect(auditPayload).not.toContain(RESET_TOKEN);
  });

  it('talep: bilinmeyen e-posta → AYNI generic 200 (numarasyon yok)', async () => {
    userFindUnique.mockResolvedValue(null as never);

    const response = await post({ email: 'yok@iznik.test' });
    const body = (await response.json()) as { ok: boolean; message: string };

    expect(response.status).toBe(200);
    expect(body.message).toContain('Talep alındı');
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it('tüketim: geçerli token + güçlü parola → 200, Argon2id hash, token temizlenir, oturumlar iptal', async () => {
    userFindUnique.mockResolvedValue({
      id: 'admin-1',
      isActive: true,
      passwordResetExpiresAt: new Date(Date.now() + 10 * 60_000),
    } as never);

    const response = await post({ token: RESET_TOKEN, newPassword: NEW_PASSWORD });

    expect(response.status).toBe(200);
    const data = userUpdateMany.mock.calls[0]![0].data as {
      passwordHash: string;
      passwordResetTokenHash: string | null;
    };
    expect(data.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(data.passwordResetTokenHash).toBeNull(); // tek kullanımlık
    expect(sessionUpdateMany).toHaveBeenCalledWith({
      where: { adminUserId: 'admin-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('replay: ikinci kullanım → 400 (token artık DB\'de yok) + H-1 failure audit', async () => {
    // Tüketim sonrası findUnique null döner (tokenHash temizlendi).
    userFindUnique.mockResolvedValue(null as never);

    const response = await post({ token: RESET_TOKEN, newPassword: NEW_PASSWORD });

    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('INVALID_RESET_TOKEN');
    // H-1: invalid token denemesi failure audit'i alır (§17.1).
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({
        action: 'password_reset',
        result: 'failure',
        afterData: { step: 'invalid_token_rejected' },
      }),
    );
  });

  it('eşzamanlı tüketim: aynı token için yalnızca bir istek başarıyla tüketir', async () => {
    userFindUnique.mockResolvedValue({
      id: 'admin-1',
      isActive: true,
      passwordResetExpiresAt: new Date(Date.now() + 10 * 60_000),
    } as never);

    let consumed = false;
    userUpdateMany.mockImplementation((async (args: unknown) => {
      const where = (args as { where: Record<string, unknown> }).where;
      if (where.passwordResetTokenHash && !consumed) {
        consumed = true;
        return { count: 1 } as never;
      }
      return { count: 0 } as never;
    }) as never);

    const [first, second] = await Promise.all([
      post({ token: RESET_TOKEN, newPassword: NEW_PASSWORD }),
      post({ token: RESET_TOKEN, newPassword: NEW_PASSWORD }),
    ]);

    expect([first.status, second.status].sort((a, b) => a - b)).toEqual([200, 400]);
    expect(userUpdateMany).toHaveBeenCalledTimes(2);
    expect(sessionUpdateMany).toHaveBeenCalledTimes(1);
    for (const call of userUpdateMany.mock.calls) {
      expect(call[0].where).toEqual(
        expect.objectContaining({
          id: 'admin-1',
          isActive: true,
          passwordResetTokenHash: expect.any(String),
          passwordResetExpiresAt: { gt: expect.any(Date) },
        }),
      );
    }
  });

  it('süresi dolmuş token → 400, token temizlenir ve expired failure audit', async () => {
    userFindUnique.mockResolvedValue({
      id: 'admin-1',
      isActive: true,
      passwordResetExpiresAt: new Date(Date.now() - 1000),
    } as never);

    const response = await post({ token: RESET_TOKEN, newPassword: NEW_PASSWORD });

    expect(response.status).toBe(400);
    const data = userUpdateMany.mock.calls[0]![0].data as {
      passwordResetTokenHash: string | null;
    };
    expect(data.passwordResetTokenHash).toBeNull();
    // Parola DEĞİŞMEDİ (tek alan güncellendi).
    expect((data as Record<string, unknown>).passwordHash).toBeUndefined();
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({
        action: 'password_reset',
        result: 'failure',
        afterData: { step: 'expired_token_rejected' },
      }),
    );
  });

  it('zayıf parola → 400 WEAK_PASSWORD, hash güncellenmez', async () => {
    userFindUnique.mockResolvedValue({
      id: 'admin-1',
      isActive: true,
      passwordResetExpiresAt: new Date(Date.now() + 10 * 60_000),
    } as never);

    const response = await post({ token: RESET_TOKEN, newPassword: 'kisa' });

    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('WEAK_PASSWORD');
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it('biçim dışı token → 400 + malformed failure audit', async () => {
    const response = await post({ token: 'kisa-token', newPassword: NEW_PASSWORD });
    expect(response.status).toBe(400);
    expect(userFindUnique).not.toHaveBeenCalled();
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({
        action: 'password_reset',
        result: 'failure',
        afterData: { step: 'malformed_token_rejected' },
      }),
    );
  });

  it('pasif kullanıcı token\'ı → 400', async () => {
    userFindUnique.mockResolvedValue({
      id: 'admin-1',
      isActive: false,
      passwordResetExpiresAt: new Date(Date.now() + 10 * 60_000),
    } as never);

    const response = await post({ token: RESET_TOKEN, newPassword: NEW_PASSWORD });
    expect(response.status).toBe(400);
  });

  it('H-1: rate limit aşımı → 429 + Retry-After + RATE_LIMIT_BLOCK audit (§8.5/§17.1)', async () => {
    vi.stubEnv('RATE_LIMIT_PASSWORD_RESET_PER_15MIN', '3');
    userFindUnique.mockResolvedValue(null as never);

    // 3 istek limit içinde (generic 200 — talep dalı).
    expect((await post({ email: 'a@iznik.test' })).status).toBe(200);
    expect((await post({ email: 'b@iznik.test' })).status).toBe(200);
    expect((await post({ email: 'c@iznik.test' })).status).toBe(200);

    // 4. istek → 429 (e-posta bombardımanı/token tahmini kapatılır).
    const blocked = await post({ email: 'd@iznik.test' });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    const body = (await blocked.json()) as { error: { code: string } };
    expect(body.error.code).toBe('RATE_LIMITED');

    // Blok audit'i yazıldı (auditBlock: true).
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'rate_limit_block', result: 'failure' }),
    );
  });
});
