import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { extractAuditRequestContext } from '@/lib/audit/request-context';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { AUTH_BODY_MAX_BYTES } from '@/lib/auth/validation';
import { getDummyPasswordHash, verifyPassword } from '@/lib/auth/password';
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  isMfaRequiredForRole,
  isValidTotpCodeFormat,
  verifyAndConsumeTotpCode,
} from '@/lib/auth/mfa';
import {
  buildSessionCookie,
  createSession,
  revokeSession,
} from '@/lib/auth/session';
import { buildCsrfCookie, issueCsrfToken } from '@/lib/auth/csrf';
import {
  evaluateLockoutState,
  registerFailedLogin,
  resetLoginFailures,
} from '@/lib/auth/lockout';
import { normalizeAndValidateEmail } from '@/lib/auth/validation';

/**
 * POST /api/admin/auth/login (spec §6.2, §8.4 türetilmiş, §8.5, §17.1).
 *
 * İki adımlı akış:
 *  1. { email, password } → MFA gerekliyse 401 MFA_REQUIRED /
 *     MFA_SETUP_REQUIRED (otpauthUrl ile) döner, oturum AÇILMAZ.
 *  2. { email, password, totpCode } → doğrulanırsa oturum açılır.
 *
 * Güvenlik:
 *  - Hata mesajları GENERIC'tir ("E-posta veya parola hatalı.") — kullanıcı
 *    numarasyonu YOK; kullanıcı yoksa da dummy Argon2 verify çalıştırılır
 *    (timing eşitleme).
 *  - Başarısız denemeler lockout sayacına işlenir (§6.2: 5 deneme → 15 dk kilit).
 *  - Genel rate-limit İKİNCİ KATMANI (§8.5 "admin login: çok sıkı limit"):
 *    withApiHandler + 'adminLogin' kuralı (IP bazlı, lockout'un üstünde;
 *    blok audit'i RATE_LIMIT_BLOCK olarak yazılır).
 *  - Başarılıda kanonik writeAuditLog(login) YAZILAMAZSA oturum İPTAL edilir
 *    ve istek başarısız döner (fail-closed privileged mutasyon sözleşmesi).
 */

const GENERIC_CREDENTIALS_ERROR = {
  error: { code: 'INVALID_CREDENTIALS', message: 'E-posta veya parola hatalı.' },
};

function generic401(): NextResponse {
  return NextResponse.json(GENERIC_CREDENTIALS_ERROR, { status: 401 });
}

async function auditLoginFailure(
  request: NextRequest,
  reason: string,
  actorId: string | null,
): Promise<void> {
  const ctx = extractAuditRequestContext(request);
  await writeAuditLog({
    actorId,
    action: AUDIT_ACTIONS.FAILED_LOGIN,
    entityType: 'admin_user',
    afterData: { reason },
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    requestId: ctx.requestId,
    result: 'failure',
  });
}

/**
 * MFA kurulumu gereken kullanıcı için TOTP secret'ı bir kez üretir; sonraki
 * adımlarda saklanan secret yeniden kullanılır (silme/DoS yok).
 */
async function ensureTotpSecret(
  userId: string,
  email: string,
): Promise<{ secret: string; otpauthUrl: string }> {
  const user = await prisma.adminUser.findUnique({
    where: { id: userId },
    select: { mfaSecretEncrypted: true, mfaEnforced: true },
  });
  if (user?.mfaSecretEncrypted) {
    const existing = decryptTotpSecret(user.mfaSecretEncrypted);
    if (existing) {
      // Legacy privileged records may have mfaEnforced=false. Repair the
      // invariant while preserving the already issued secret, so the setup
      // flow remains usable under the DB check constraint.
      if (!user.mfaEnforced) {
        await prisma.adminUser.update({
          where: { id: userId },
          data: { mfaEnforced: true },
        });
      }
      return { secret: existing, otpauthUrl: buildOtpauthUrl(email, existing) };
    }
  }
  const { secret } = generateTotpSecret(email);
  await prisma.adminUser.update({
    where: { id: userId },
    data: { mfaSecretEncrypted: encryptTotpSecret(secret), mfaEnforced: true },
  });
  return { secret, otpauthUrl: buildOtpauthUrl(email, secret) };
}

function buildOtpauthUrl(email: string, secretBase32: string): string {
  const label = encodeURIComponent(`Iznik 3D Rehber:${email}`);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(
    'Iznik 3D Rehber',
  )}&algorithm=SHA1&digits=6&period=30`;
}

export const POST = withApiHandler(
  { rateLimit: 'adminLogin', methods: ['POST'], maxBodyBytes: AUTH_BODY_MAX_BYTES },
  async ({ request, body }) => {
    if (!body) {
      return NextResponse.json(
        { error: { code: 'BAD_REQUEST', message: 'Geçersiz istek gövdesi.' } },
        { status: 400 },
      );
    }

    const emailResult = normalizeAndValidateEmail(body.email);
    const password = body.password;
    const totpCode = body.totpCode;
    if (!emailResult.ok || typeof password !== 'string' || password.length === 0) {
      return generic401();
    }
    if (totpCode !== undefined && !isValidTotpCodeFormat(totpCode)) {
      return generic401();
    }

    const user = await prisma.adminUser.findUnique({
      where: { email: emailResult.email },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        role: true,
        isActive: true,
        mfaEnabled: true,
        mfaEnforced: true,
        mfaSecretEncrypted: true,
        failedLoginCount: true,
        lockedUntil: true,
      },
    });

    // Kullanıcı yok → dummy verify (timing eşitleme) + generic 401.
    if (!user) {
      await verifyPassword(password, await getDummyPasswordHash());
      await auditLoginFailure(request, 'unknown_user', null);
      return generic401();
    }

    // Pasif admin → generic 401 (varlık bilgisi sızdırılmaz).
    if (!user.isActive) {
      await verifyPassword(password, await getDummyPasswordHash());
      await auditLoginFailure(request, 'user_inactive', user.id);
      return generic401();
    }

    // Parola doğrulama — KİLİT KONTROLÜNDEN ÖNCE (güvenlik incelemesi M-1):
    // kilit durumu paroladan önce açığa çıkarsa "kilitli hesap var mı"
    // numarasyonu (kilitli + yanlış parola → 423 mü, 401 mi?) mümkün olur.
    const passwordOk = await verifyPassword(password, user.passwordHash);
    if (!passwordOk) {
      await registerFailedLogin(user.id);
      await auditLoginFailure(request, 'bad_password', user.id);
      return generic401();
    }

    // Hesap kilidi (§6.2) — yalnızca DOĞRU parola sahiplerine açıklanır:
    // kilitli + yanlış parola yukarıda generic 401 aldı (kullanıcı yok ile
    // ayırt edilemez); kilitli + doğru parola → 423.
    const lockState = evaluateLockoutState(user.failedLoginCount, user.lockedUntil);
    if (lockState.isLocked) {
      await auditLoginFailure(request, 'account_locked', user.id);
      return NextResponse.json(
        {
          error: {
            code: 'ACCOUNT_LOCKED',
            message: 'Çok fazla başarısız deneme. Hesap geçici olarak kilitli.',
          },
        },
        { status: 423 },
      );
    }

    // ---- MFA akışı (§6.2: privileged roller için zorunlu) ----
    // Privileged rol politikası DB'deki mfaEnforced bayrağına bırakılamaz:
    // eski/bozuk bir kayıt bu bayrağı false taşısa bile parola ile session
    // oluşturulmasına izin verilmez. Viewer'ın mevcut opt-in politikası
    // (mfaEnabled=true ise MFA) korunur.
    const mfaRequired = user.mfaEnabled || isMfaRequiredForRole(user.role);

    if (mfaRequired && !user.mfaEnabled) {
      // İlk kurulum: secret üret/kullan, otpauthUrl'i parola doğrulanmış
      // istemciye ver; oturum henüz AÇILMAZ.
      if (!isValidTotpCodeFormat(totpCode)) {
        const { otpauthUrl } = await ensureTotpSecret(user.id, user.email);
        return NextResponse.json(
          {
            error: {
              code: 'MFA_SETUP_REQUIRED',
              message:
                'Çok faktörlü doğrulama zorunludur. Authenticator uygulamanızı kurun ve kodu girin.',
            },
            otpauthUrl,
          },
          { status: 401 },
        );
      }
      const secret = decryptTotpSecret(user.mfaSecretEncrypted ?? '');
      if (!secret || !(await verifyAndConsumeTotpCode(secret, totpCode, user.id))) {
        await registerFailedLogin(user.id);
        await auditLoginFailure(request, 'bad_totp_setup', user.id);
        return generic401();
      }
      // Kurulum tamamlandı → MFA aktif.
      await prisma.adminUser.update({
        where: { id: user.id },
        data: { mfaEnabled: true, mfaEnforced: true },
      });
    } else if (mfaRequired) {
      if (!isValidTotpCodeFormat(totpCode)) {
        // MFA zaten etkin ama kullanıcı authenticator uygulamasını kaybettiyse
        // tekrar QR kodu gönderebiliriz — şifre doğrulandıktan sonra bu bilgi
        // güvenle verilebilir (authenticator yeniden kurulum).
        const existingSecret = decryptTotpSecret(user.mfaSecretEncrypted ?? '');
        const otpauthUrl = existingSecret
          ? buildOtpauthUrl(user.email, existingSecret)
          : undefined;
        return NextResponse.json(
          {
            error: {
              code: 'MFA_REQUIRED',
              message: 'Çok faktörlü doğrulama kodu gerekli.',
            },
            ...(otpauthUrl ? { otpauthUrl } : {}),
          },
          { status: 401 },
        );
      }
      const secret = decryptTotpSecret(user.mfaSecretEncrypted ?? '');
      if (!secret || !(await verifyAndConsumeTotpCode(secret, totpCode, user.id))) {
        await registerFailedLogin(user.id);
        await auditLoginFailure(request, 'bad_totp', user.id);
        return generic401();
      }
      // A legacy configured user may still have the flag disabled. Repair the
      // persisted privileged-role invariant only after MFA succeeds.
      if (isMfaRequiredForRole(user.role) && !user.mfaEnforced) {
        await prisma.adminUser.update({
          where: { id: user.id },
          data: { mfaEnforced: true },
        });
      }
    }

    // ---- Başarı: sayaç sıfırla, oturum oluştur, audit yaz (fail-closed) ----
    await resetLoginFailures(user.id);
    const ctx = extractAuditRequestContext(request);
    const session = await createSession({
      adminUserId: user.id,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });

    const auditResult = await writeAuditLog({
      actorId: user.id,
      action: AUDIT_ACTIONS.LOGIN,
      entityType: 'admin_user',
      entityId: user.id,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      requestId: ctx.requestId,
      result: 'success',
    });

    if (!auditResult.ok) {
      // Fail-closed sözleşme: audit yazılamayan privileged mutasyon ilerlemez.
      await revokeSession(session.token);
      return NextResponse.json(
        { error: { code: 'LOGIN_FAILED', message: 'Giriş tamamlanamadı.' } },
        { status: 500 },
      );
    }

    await prisma.adminUser.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

  const csrfToken = issueCsrfToken();
    const response = NextResponse.json({ ok: true, csrfToken }, { status: 200 });
    response.cookies.set(buildSessionCookie(session.token, session.absoluteExpiresAt));
    response.cookies.set(buildCsrfCookie(csrfToken));
    return response;
  },
);
