import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import * as OTPAuth from 'otpauth';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    adminUser: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    adminSession: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { hashPassword } from '@/lib/auth/password';
import { encryptTotpSecret } from '@/lib/auth/mfa';
import { POST as login } from '@/app/api/admin/auth/login/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const userFindUnique = vi.mocked(prisma.adminUser.findUnique);
const userUpdate = vi.mocked(prisma.adminUser.update);
const userUpdateMany = vi.mocked(prisma.adminUser.updateMany);
const sessionCreate = vi.mocked(prisma.adminSession.create);
const sessionUpdateMany = vi.mocked(prisma.adminSession.updateMany);
const auditCreate = vi.mocked(prisma.auditLog.create);

const PASSWORD = 'super-gizli-parola-123';

/** withApiHandler imzası: ikinci argüman route context (params promise). */
const ROUTE_CTX = { params: Promise.resolve({} as Record<string, string>) };

function makeRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** login çağrısını route context ile sarmalar. */
function makeRequest2(body: unknown): Promise<Response> {
  return login(makeRequest(body), ROUTE_CTX) as Promise<Response>;
}

function totpFor(secretBase32: string): string {
  return new OTPAuth.TOTP({
    issuer: 'Iznik 3D Rehber',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  }).generate();
}

const TOTP_SECRET = new OTPAuth.Secret({ size: 20 }).base32;

async function mfaUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'admin-1',
    email: 'admin@iznik.test',
    passwordHash: await hashPassword(PASSWORD),
    role: 'SUPER_ADMIN',
    isActive: true,
    mfaEnabled: true,
    mfaEnforced: true,
    mfaSecretEncrypted: encryptTotpSecret(TOTP_SECRET),
    failedLoginCount: 0,
    lockedUntil: null,
    ...overrides,
  };
}

const auditActions = () =>
  auditCreate.mock.calls.map((c) => c[0].data as { action: string; result: string });

describe('POST /api/admin/auth/login (spec §6.2, §17.1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // adminLogin rate-limit ikinci katmanı (§8.5) testler arasında sıfırlanır.
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    userUpdate.mockResolvedValue({} as never);
    // TOTP atomik tüketimi (L-1) ve registerFailedLogin (L-5) varsayılan
    // olarak "eşleşti" döner; testler gerektiğinde override eder.
    userUpdateMany.mockResolvedValue({ count: 1 } as never);
    sessionCreate.mockResolvedValue({ id: 'session-1' } as never);
    sessionUpdateMany.mockResolvedValue({ count: 0 } as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('yanlış parola → generic 401 + failed_login audit + lockout sayacı', async () => {
    userFindUnique.mockResolvedValue(await mfaUser() as never);

    const response = await makeRequest2({ email: 'admin@iznik.test', password: 'yanlis-parola-123' });

    expect(response.status).toBe(401);
    const body = (await response.json()) as { error: { message: string } };
    expect(body.error.message).toBe('E-posta veya parola hatalı.');
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'failed_login', result: 'failure' }),
    );
    // Lockout sayacı işlendi (L-5: atomik increment).
    const updateArgs = userUpdateMany.mock.calls[0]![0].data as {
      failedLoginCount: { increment: number };
    };
    expect(updateArgs.failedLoginCount).toEqual({ increment: 1 });
    expect(sessionCreate).not.toHaveBeenCalled();
  });

  it('kullanıcı yok → aynı generic mesaj (numarasyon yok), session yok', async () => {
    userFindUnique.mockResolvedValue(null as never);

    const response = await makeRequest2({ email: 'yok@iznik.test', password: 'herhangi-parola-12' });
    const body = (await response.json()) as { error: { message: string } };

    expect(response.status).toBe(401);
    expect(body.error.message).toBe('E-posta veya parola hatalı.');
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'failed_login' }),
    );
    expect(sessionCreate).not.toHaveBeenCalled();
  });

  it('pasif admin → generic 401 (varlık sızdırılmaz)', async () => {
    userFindUnique.mockResolvedValue(await mfaUser({ isActive: false }) as never);

    const response = await makeRequest2({ email: 'admin@iznik.test', password: PASSWORD });
    expect(response.status).toBe(401);
    expect(sessionCreate).not.toHaveBeenCalled();
  });

  it('kilitli hesap + DOĞRU parola → 423 ACCOUNT_LOCKED', async () => {
    userFindUnique.mockResolvedValue(
      (await mfaUser({ failedLoginCount: 5, lockedUntil: new Date(Date.now() + 10 * 60_000) })) as never,
    );

    const response = await makeRequest2({ email: 'admin@iznik.test', password: PASSWORD });

    expect(response.status).toBe(423);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('ACCOUNT_LOCKED');
    expect(sessionCreate).not.toHaveBeenCalled();
  });

  it('M-1: kilitli hesap + YANLIŞ parola → generic 401 (kullanıcı yok ile AYNI, numarasyon yok)', async () => {
    userFindUnique.mockResolvedValue(
      (await mfaUser({ failedLoginCount: 5, lockedUntil: new Date(Date.now() + 10 * 60_000) })) as never,
    );

    const response = await makeRequest2({ email: 'admin@iznik.test', password: 'yanlis-parola-123' });

    // Kilit durumu yalnızca doğru parola sahiplerine açıklanır (M-1):
    // yanlış parolada kilitli hesap, var olmayan hesapla ayırt edilemez.
    expect(response.status).toBe(401);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe('INVALID_CREDENTIALS');
    expect(body.error.message).toBe('E-posta veya parola hatalı.');
    expect(sessionCreate).not.toHaveBeenCalled();
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'failed_login', result: 'failure' }),
    );
  });

  it('MFA gerekli, kod yok → 401 MFA_REQUIRED, otpauthUrl sızmaz, oturum AÇILMAZ', async () => {
    userFindUnique.mockResolvedValue(await mfaUser() as never);

    const response = await makeRequest2({ email: 'admin@iznik.test', password: PASSWORD });

    expect(response.status).toBe(401);
    const body = (await response.json()) as { error: { code: string }; otpauthUrl?: string };
    expect(body.error.code).toBe('MFA_REQUIRED');
    expect(body.otpauthUrl).toBeUndefined();
    expect(sessionCreate).not.toHaveBeenCalled();
  });

  it('yanlış TOTP → generic 401 + sayaç', async () => {
    userFindUnique.mockResolvedValue(await mfaUser() as never);

    const response = await makeRequest2({ email: 'admin@iznik.test', password: PASSWORD, totpCode: '000001' });

    expect(response.status).toBe(401);
    const body = (await response.json()) as { error: { message: string } };
    expect(body.error.message).toBe('E-posta veya parola hatalı.');
    expect(userUpdateMany).toHaveBeenCalled(); // registerFailedLogin (L-5)
  });

  it('doğru parola + geçerli TOTP → 200, HttpOnly/SameSite=Lax cookie, login audit', async () => {
    userFindUnique.mockResolvedValue(await mfaUser() as never);

    const response = (await makeRequest2({
      email: 'admin@iznik.test',
      password: PASSWORD,
      totpCode: totpFor(TOTP_SECRET),
    })) as NextResponse;

    expect(response.status).toBe(200);
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'login', result: 'success' }),
    );

    const sessionCookie = response.cookies.get('iznik_admin_session');
    expect(sessionCookie).toBeDefined();
    expect(sessionCookie!.httpOnly).toBe(true);
    expect(sessionCookie!.sameSite).toBe('lax');
    // Token plaintext DB'ye yazılmadı (hash yazıldı).
    const created = sessionCreate.mock.calls[0]![0].data as { tokenHash: string };
    expect(created.tokenHash).not.toBe(sessionCookie!.value);
    expect(created.tokenHash).toHaveLength(64); // SHA-256 hex
    // CSRF double-submit cookie'si de set edildi.
    expect(response.cookies.get('iznik_admin_csrf')).toBeDefined();
  });

  it('mfaEnforced + mfaEnabled=false → MFA_SETUP_REQUIRED + otpauthUrl', async () => {
    userFindUnique.mockResolvedValue(
      (await mfaUser({ mfaEnabled: false, mfaSecretEncrypted: encryptTotpSecret(TOTP_SECRET) })) as never,
    );

    const response = await makeRequest2({ email: 'admin@iznik.test', password: PASSWORD });

    expect(response.status).toBe(401);
    const body = (await response.json()) as { error: { code: string }; otpauthUrl: string };
    expect(body.error.code).toBe('MFA_SETUP_REQUIRED');
    expect(body.otpauthUrl).toContain('otpauth://totp/');
    expect(sessionCreate).not.toHaveBeenCalled();
  });

  it('legacy privileged kayıt: mfaEnforced=false + mfaEnabled=false → MFA_SETUP_REQUIRED, session yok', async () => {
    userFindUnique.mockResolvedValue(
      (await mfaUser({
        mfaEnforced: false,
        mfaEnabled: false,
        mfaSecretEncrypted: null,
      })) as never,
    );

    const response = await makeRequest2({ email: 'admin@iznik.test', password: PASSWORD });

    expect(response.status).toBe(401);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('MFA_SETUP_REQUIRED');
    expect((response as NextResponse).cookies.get('iznik_admin_session')).toBeUndefined();
    expect(sessionCreate).not.toHaveBeenCalled();
    expect(userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ mfaEnforced: true }) }),
    );
  });

  it('Viewer için mevcut opt-in politikası korunur: MFA bayrakları kapalıysa login olabilir', async () => {
    userFindUnique.mockResolvedValue(
      (await mfaUser({ role: 'VIEWER', mfaEnforced: false, mfaEnabled: false })) as never,
    );

    const response = await makeRequest2({ email: 'admin@iznik.test', password: PASSWORD });

    expect(response.status).toBe(200);
    expect((response as NextResponse).cookies.get('iznik_admin_session')).toBeDefined();
  });

  it('audit yazılamazsa oturum İPTAL edilir ve 500 döner (fail-closed)', async () => {
    // Farklı e-posta: önceki testin TOTP kodu replay korumasına takılmasın.
    userFindUnique.mockResolvedValue(
      (await mfaUser({ email: 'failclosed@iznik.test' })) as never,
    );
    auditCreate.mockRejectedValue(new Error('audit db down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await makeRequest2({
      email: 'failclosed@iznik.test',
      password: PASSWORD,
      totpCode: totpFor(TOTP_SECRET),
    });

    expect(response.status).toBe(500);
    expect(sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { revokedAt: expect.any(Date) } }),
    );
    consoleSpy.mockRestore();
  });

  it('geçersiz JSON body → 400', async () => {
    const request = new NextRequest('http://localhost/api/admin/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'not-json',
    });
    const response = await login(request, ROUTE_CTX);
    expect(response.status).toBe(400);
  });
});
