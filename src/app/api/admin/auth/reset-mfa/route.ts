import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { extractAuditRequestContext } from '@/lib/audit/request-context';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { getDummyPasswordHash, verifyPassword } from '@/lib/auth/password';
import { resetLoginFailures } from '@/lib/auth/lockout';
import { normalizeAndValidateEmail } from '@/lib/auth/validation';
import { AUTH_BODY_MAX_BYTES } from '@/lib/auth/validation';

/**
 * POST /api/admin/auth/reset-mfa (spec §6.2 acil durum — self-service).
 *
 * Yalnızca e-posta + parola ile doğrulanmış kullanıcı MFA'sını sıfırlayabilir.
 * MFA sıfırlanınca:
 *  - mfaEnabled = false
 *  - mfaEnforced = true (tekrar kurulum zorunlu)
 *  - mfaSecretEncrypted = null (eski secret silinir)
 *  - lastTotpTimeStep = null
 *  - lastTotpCodeHash = null
 *  - failedLoginCount = 0 (kilit varsa açılır)
 *
 * Güvenlik:
 *  - Parola doğrulamasından GEÇMİŞ kullanıcı kendi MFA'sını sıfırlayabilir
 *  - Audit log'a yazılır
 *  - Rate limit: adminLogin ile aynı (5/15dk)
 */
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
    if (!emailResult.ok || typeof password !== 'string' || password.length === 0) {
      return NextResponse.json(
        { error: { code: 'INVALID_CREDENTIALS', message: 'E-posta veya parola hatalı.' } },
        { status: 401 },
      );
    }

    const user = await prisma.adminUser.findUnique({
      where: { email: emailResult.email },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        isActive: true,
      },
    });

    if (!user) {
      await verifyPassword(password, await getDummyPasswordHash());
      return NextResponse.json(
        { error: { code: 'INVALID_CREDENTIALS', message: 'E-posta veya parola hatalı.' } },
        { status: 401 },
      );
    }

    if (!user.isActive) {
      await verifyPassword(password, await getDummyPasswordHash());
      return NextResponse.json(
        { error: { code: 'INVALID_CREDENTIALS', message: 'E-posta veya parola hatalı.' } },
        { status: 401 },
      );
    }

    const passwordOk = await verifyPassword(password, user.passwordHash);
    if (!passwordOk) {
      return NextResponse.json(
        { error: { code: 'INVALID_CREDENTIALS', message: 'E-posta veya parola hatalı.' } },
        { status: 401 },
      );
    }

    // MFA sıfırlama
    await prisma.adminUser.update({
      where: { id: user.id },
      data: {
        mfaEnabled: false,
        mfaEnforced: true, // tekrar kurulum zorunlu
        mfaSecretEncrypted: null,
        lastTotpTimeStep: null,
        lastTotpCodeHash: null,
        lastTotpUsedAt: null,
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });

    // Audit log
    const ctx = extractAuditRequestContext(request);
    await writeAuditLog({
      actorId: user.id,
      action: AUDIT_ACTIONS.UPDATE,
      entityType: 'admin_user',
      entityId: user.id,
      afterData: { mfaEnabled: false },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      requestId: ctx.requestId,
      result: 'success',
    });

    return NextResponse.json({ ok: true }, { status: 200 });
  },
);