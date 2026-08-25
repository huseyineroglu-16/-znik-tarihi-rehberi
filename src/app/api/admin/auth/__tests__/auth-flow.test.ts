import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, type NextResponse } from 'next/server';
import * as OTPAuth from 'otpauth';

/**
 * §21.1 Authentication — UÇTAN UCA AKIŞ testleri.
 *
 * Mevcut birim testler (login.route, session, requireRole, lockout) her
 * katmanı AYRI AYRI doğruluyor; bu dosya katmanları ZİNCİRLE bağlar:
 *
 *  Akış A (tam login zinciri):
 *    parola → MFA_REQUIRED → TOTP → session cookie → admin API erişimi →
 *    logout → aynı cookie ile erişim 401 (server-side invalidation).
 *
 *  Akış B (hesap kilitleme zinciri):
 *    5 yanlış parola (sayacın atomik birikmesi simüle) → DOĞRU parola →
 *    423 ACCOUNT_LOCKED; oturum hiç açılmaz.
 *
 * Mock prisma DURUMLUDUR (stateful): failedLoginCount/lockedUntil sayacı,
 * TOTP replay timestep'i/hash'i ve session tablosu (tokenHash → kayıt) gerçek DB
 * semantiğiyle güncellenir — kanonik auth primitifleri DEĞİŞTİRİLMEZ.
 */

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    adminUser: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    adminSession: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    site: { findMany: vi.fn(), count: vi.fn() },
    adminUserCityAccess: { findMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { hashPassword } from '@/lib/auth/password';
import { encryptTotpSecret } from '@/lib/auth/mfa';
import { hashSessionToken } from '@/lib/auth/session';
import { POST as login } from '@/app/api/admin/auth/login/route';
import { POST as logout } from '@/app/api/admin/auth/logout/route';
import { GET as listSites } from '@/app/api/admin/sites/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const userFindUnique = vi.mocked(prisma.adminUser.findUnique);
const userUpdate = vi.mocked(prisma.adminUser.update);
const userUpdateMany = vi.mocked(prisma.adminUser.updateMany);
const sessionCreate = vi.mocked(prisma.adminSession.create);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const sessionUpdateMany = vi.mocked(prisma.adminSession.updateMany);
const siteFindMany = vi.mocked(prisma.site.findMany);
const siteCount = vi.mocked(prisma.site.count);
const accessFindMany = vi.mocked(prisma.adminUserCityAccess.findMany);
const auditCreate = vi.mocked(prisma.auditLog.create);

const PASSWORD = 'super-gizli-parola-123';
const TOTP_SECRET = new OTPAuth.Secret({ size: 20 }).base32;

const ROUTE_CTX = { params: Promise.resolve({} as Record<string, string>) };

// ───────────────────── Stateful sahte DB ─────────────────────

interface StatefulUser {
  id: string;
  email: string;
  passwordHash: string;
  role: string;
  isActive: boolean;
  mfaEnabled: boolean;
  mfaEnforced: boolean;
  mfaSecretEncrypted: string;
  failedLoginCount: number;
  lockedUntil: Date | null;
  lastTotpCodeHash: string | null;
  lastTotpTimeStep: number | null;
}

interface StatefulSession {
  tokenHash: string;
  adminUserId: string;
  revokedAt: Date | null;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
}

let user: StatefulUser;
/** tokenHash → kayıt (createSession yazar, validateSession okur). */
const sessions = new Map<string, StatefulSession>();

function freshUser(overrides: Partial<StatefulUser> = {}): StatefulUser {
  return {
    id: 'admin-1',
    email: 'admin@iznik.test',
    passwordHash: 'SET_IN_BEFORE_EACH',
    role: 'SUPER_ADMIN',
    isActive: true,
    mfaEnabled: true,
    mfaEnforced: true,
    mfaSecretEncrypted: encryptTotpSecret(TOTP_SECRET),
    failedLoginCount: 0,
    lockedUntil: null,
    lastTotpCodeHash: null,
    lastTotpTimeStep: null,
    ...overrides,
  };
}

function sessionRecordFor(tokenHash: string) {
  const now = Date.now();
  return {
    id: `session-${tokenHash.slice(0, 8)}`,
    adminUserId: user.id,
    tokenHash,
    idleExpiresAt: new Date(now + 30 * 60_000),
    absoluteExpiresAt: new Date(now + 8 * 3_600_000),
    revokedAt: sessions.get(tokenHash)?.revokedAt ?? null,
    ipAddress: null,
    userAgent: null,
    createdAt: new Date(now),
    adminUser: {
      id: user.id,
      email: user.email,
      name: 'Flow Admin',
      role: user.role,
      isActive: user.isActive,
      mfaEnabled: user.mfaEnabled,
      mfaEnforced: user.mfaEnforced,
    },
  };
}

/**
 * registerFailedLogin + verifyAndConsumeTotpCode semantiğini stateful
 * uygular (lockout.ts L-5 atomik adımları ve mfa.ts L-1 replay koruması).
 */
function installStatefulUserMocks(): void {
  userFindUnique.mockImplementation((async (args: unknown) => {
    const { where } = args as { where: { email?: string; id?: string } };
    if (where?.email !== undefined) {
      return where.email === user.email ? { ...user } : null;
    }
    return where?.id === user.id ? { ...user } : null;
  }) as never);

  userUpdate.mockImplementation((async (args: unknown) => {
    const { data } = args as { data: Record<string, unknown> };
    if ('lastLoginAt' in data) return { ...user };
    if ('failedLoginCount' in data) {
      user.failedLoginCount = 0;
      user.lockedUntil = null;
    }
    if ('mfaEnabled' in data) user.mfaEnabled = true;
    return { ...user };
  }) as never);

  userUpdateMany.mockImplementation((async (args: unknown) => {
    const { where, data } = args as {
      where: Record<string, unknown> & { failedLoginCount?: { lt?: number; gte?: number } };
      data: Record<string, unknown>;
    };

    // TOTP atomik tüketimi: yalnızca ileri timestep'i güncelle.
    if ('lastTotpTimeStep' in data) {
      const codeHash = data.lastTotpCodeHash as string;
      const timeStep = data.lastTotpTimeStep as number;
      const replay =
        user.lastTotpTimeStep !== null && user.lastTotpTimeStep >= timeStep;
      if (replay) return { count: 0 };
      user.lastTotpCodeHash = codeHash;
      user.lastTotpTimeStep = timeStep;
      return { count: 1 };
    }

    // registerFailedLogin adım 1: eşik altı atomik artış.
    if (where.failedLoginCount?.lt !== undefined) {
      if (user.failedLoginCount < where.failedLoginCount.lt) {
        user.failedLoginCount += 1;
        return { count: 1 };
      }
      return { count: 0 };
    }

    // registerFailedLogin adım 2: eşik-1'e ulaşınca artış + kilit TEK sorguda.
    if (where.failedLoginCount?.gte !== undefined) {
      const lockExpired =
        user.lockedUntil === null || user.lockedUntil.getTime() <= Date.now();
      if (user.failedLoginCount >= where.failedLoginCount.gte && lockExpired) {
        user.failedLoginCount += 1;
        user.lockedUntil = new Date(Date.now() + 15 * 60_000);
        return { count: 1 };
      }
      return { count: 0 };
    }
    return { count: 0 };
  }) as never);
}

function installStatefulSessionMocks(): void {
  sessionCreate.mockImplementation((async (args: unknown) => {
    const { data } = args as { data: { tokenHash: string; adminUserId: string } };
    sessions.set(data.tokenHash, {
      tokenHash: data.tokenHash,
      adminUserId: data.adminUserId,
      revokedAt: null,
      idleExpiresAt: new Date(Date.now() + 30 * 60_000),
      absoluteExpiresAt: new Date(Date.now() + 8 * 3_600_000),
    });
    return { id: `session-${sessions.size}` };
  }) as never);

  sessionFindUnique.mockImplementation((async (args: unknown) => {
    const { where } = args as { where: { tokenHash?: string } };
    const tokenHash = where?.tokenHash;
    if (!tokenHash || !sessions.has(tokenHash)) return null;
    return sessionRecordFor(tokenHash);
  }) as never);

  sessionUpdate.mockResolvedValue({} as never);

  sessionUpdateMany.mockImplementation((async (args: unknown) => {
    const { where, data } = args as {
      where: { tokenHash?: string; adminUserId?: string; revokedAt?: null };
      data: { revokedAt?: Date };
    };
    if (where?.tokenHash !== undefined) {
      const record = sessions.get(where.tokenHash);
      if (record && data.revokedAt) record.revokedAt = data.revokedAt;
    }
    if (where?.adminUserId !== undefined && where?.revokedAt === null && data.revokedAt) {
      for (const record of sessions.values()) {
        if (record.adminUserId === where.adminUserId) record.revokedAt = data.revokedAt;
      }
    }
    return { count: 1 };
  }) as never);
}

// ───────────────────── İstek yardımcıları ─────────────────────

function loginRequest(body: unknown): Promise<Response> {
  const request = new NextRequest('http://localhost/api/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return login(request, ROUTE_CTX) as Promise<Response>;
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

/** Login yanıtından (Set-Cookie) session + CSRF cookie değerlerini çıkarır. */
function cookieValues(loginResponse: Response): { session: string; csrf: string } {
  const next = loginResponse as NextResponse;
  const session = next.cookies.get('iznik_admin_session')?.value ?? '';
  const csrf = next.cookies.get('iznik_admin_csrf')?.value ?? '';
  expect(session).not.toBe('');
  expect(csrf).not.toBe('');
  return { session, csrf };
}

function adminGet(path: string, sessionToken: string): Promise<Response> {
  const request = new NextRequest(`http://localhost${path}`, {
    method: 'GET',
    headers: { cookie: `iznik_admin_session=${sessionToken}` },
  });
  return listSites(request, ROUTE_CTX) as Promise<Response>;
}

function logoutRequest(
  sessionToken: string,
  csrf: string | null,
): Promise<Response> {
  const headers: Record<string, string> = {
    cookie: `iznik_admin_session=${sessionToken}`,
  };
  if (csrf !== null) {
    headers.cookie += `; iznik_admin_csrf=${csrf}`;
    headers['x-csrf-token'] = csrf;
  }
  const request = new NextRequest('http://localhost/api/admin/auth/logout', {
    method: 'POST',
    headers,
  });
  return logout(request, ROUTE_CTX) as Promise<Response>;
}

// ───────────────────── Testler ─────────────────────

describe('§21.1 Akış A: parola → MFA → oturum → admin erişimi → logout → geçersiz', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    sessions.clear();
    user = freshUser({ passwordHash: await hashPassword(PASSWORD) });
    installStatefulUserMocks();
    installStatefulSessionMocks();
    auditCreate.mockResolvedValue({} as never);
    siteFindMany.mockResolvedValue([] as never);
    siteCount.mockResolvedValue(0 as never);
    accessFindMany.mockResolvedValue([{ cityId: 'city-1' }] as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('tam zincir: MFA_REQUIRED → TOTP → cookie → admin 200 → logout → admin 401', async () => {
    // 1. Adım — yalnız parola: oturum AÇILMAZ, MFA_REQUIRED döner.
    const mfaRequired = await loginRequest({ email: user.email, password: PASSWORD });
    expect(mfaRequired.status).toBe(401);
    expect(((await mfaRequired.json()) as { error: { code: string } }).error.code).toBe(
      'MFA_REQUIRED',
    );
    expect(sessions.size).toBe(0);

    // 2. Adım — parola + geçerli TOTP: oturum açılır, cookie'ler set edilir.
    const loggedIn = await loginRequest({
      email: user.email,
      password: PASSWORD,
      totpCode: totpFor(TOTP_SECRET),
    });
    expect(loggedIn.status).toBe(200);
    const { session, csrf } = cookieValues(loggedIn);
    expect(sessions.size).toBe(1);

    // DB'ye yazılan token HASH'tir — cookie'deki plaintext DEĞİL (§6.2).
    const [storedHash] = sessions.keys();
    expect(storedHash).toBe(hashSessionToken(session));
    expect(storedHash).not.toBe(session);

    // 3. Adım — session cookie ile admin API erişimi: 200.
    const beforeLogout = await adminGet('/api/admin/sites', session);
    expect(beforeLogout.status).toBe(200);

    // 4. Adım — logout (CSRF double-submit ile): 200 + cookie temizlenir.
    const loggedOut = await logoutRequest(session, csrf);
    expect(loggedOut.status).toBe(200);
    const cleared = (loggedOut as NextResponse).cookies.get('iznik_admin_session');
    expect(cleared?.value).toBe('');

    // 5. Adım — AYNI cookie artık GEÇERSİZ: server-side revocation → 401.
    const afterLogout = await adminGet('/api/admin/sites', session);
    expect(afterLogout.status).toBe(401);

    // Logout audit'i yazıldı.
    const actions = auditCreate.mock.calls.map(
      (c) => (c[0].data as { action: string }).action,
    );
    expect(actions).toContain('logout');
  });

  it('logout CSRF\'siz → 403; oturum GEÇERLİ kalır (revocation yok)', async () => {
    const loggedIn = await loginRequest({
      email: user.email,
      password: PASSWORD,
      totpCode: totpFor(TOTP_SECRET),
    });
    expect(loggedIn.status).toBe(200);
    const { session } = cookieValues(loggedIn);

    const noCsrf = await logoutRequest(session, null);
    expect(noCsrf.status).toBe(403);

    // Oturum hâlâ açık — CSRF reddi revocation yapmaz.
    const stillValid = await adminGet('/api/admin/sites', session);
    expect(stillValid.status).toBe(200);
  });

  it('logout oturumsuz → 401; logout sonrası TOTP replay ile yeniden login reddi', async () => {
    const noSession = await logoutRequest('unknown-token', 'csrf-x');
    expect(noSession.status).toBe(401);

    // Başarılı loginde tüketilen TOTP kodu TEKRAR kullanılamaz (L-1 replay).
    const code = totpFor(TOTP_SECRET);
    const first = await loginRequest({
      email: user.email,
      password: PASSWORD,
      totpCode: code,
    });
    expect(first.status).toBe(200);
    cookieValues(first);

    user.failedLoginCount = 0; // sayaç temizliği (başarılı login zaten sıfırlar)
    const replay = await loginRequest({
      email: user.email,
      password: PASSWORD,
      totpCode: code,
    });
    expect(replay.status).toBe(401);
    expect(sessions.size).toBe(1); // ikinci oturum AÇILMADI
  });
});

describe('§21.1 Akış B: 5 yanlış parola → hesap kilitlenir → DOĞRU parola 423', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    // Bu akış 6+ login isteği atar; adminLogin IP rate-limit'i (5/15 dk,
    // §8.5 ikinci katman) lockout DAVRANIŞINI gölgelemesin diye test
    // override'ı ile yükseltilir (katman ayrımı login-rate-limit.test.ts'te
    // ayrıca doğrulanır).
    vi.stubEnv('RATE_LIMIT_ADMIN_LOGIN_PER_15MIN', '50');
    sessions.clear();
    user = freshUser({ passwordHash: await hashPassword(PASSWORD) });
    installStatefulUserMocks();
    installStatefulSessionMocks();
    auditCreate.mockResolvedValue({} as never);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('sayacın atomik birikmesiyle kilit; doğru parola bile 423 alır', async () => {
    // 5 yanlış parola denemesi — her biri sayacı artırır.
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const response = await loginRequest({
        email: user.email,
        password: 'yanlis-parola-123',
      });
      expect(response.status).toBe(401);
      expect(user.failedLoginCount).toBe(attempt);
    }

    // 5. denemede kilit set edildi (lockout.ts adım 2).
    expect(user.lockedUntil).not.toBeNull();
    expect(user.lockedUntil!.getTime()).toBeGreaterThan(Date.now());

    // DOĞRU parola → 423 ACCOUNT_LOCKED (kilit yalnız doğru parola
    // sahibine açıklanır — M-1).
    const lockedOut = await loginRequest({ email: user.email, password: PASSWORD });
    expect(lockedOut.status).toBe(423);
    const body = (await lockedOut.json()) as { error: { code: string } };
    expect(body.error.code).toBe('ACCOUNT_LOCKED');

    // Geçerli TOTP gönderilse bile kilit önceliklidir → oturum YOK.
    expect(sessions.size).toBe(0);
  });

  it('kilit süresi dolunca doğru parola + TOTP ile login mümkün (kurtarma)', async () => {
    for (let i = 0; i < 5; i += 1) {
      await loginRequest({ email: user.email, password: 'yanlis-parola-123' });
    }
    expect(user.lockedUntil).not.toBeNull();

    // Kilidi geri sar (süre doldu senaryosu).
    user.lockedUntil = new Date(Date.now() - 1000);

    const recovered = await loginRequest({
      email: user.email,
      password: PASSWORD,
      totpCode: totpFor(TOTP_SECRET),
    });
    expect(recovered.status).toBe(200);
    expect(sessions.size).toBe(1);
    // Başarılı login sayacı sıfırladı (resetLoginFailures).
    expect(user.failedLoginCount).toBe(0);
    expect(user.lockedUntil).toBeNull();
  });
});
