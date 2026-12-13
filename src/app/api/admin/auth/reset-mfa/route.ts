import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { requireRole, requireRoleErrorResponse } from '@/lib/auth/requireRole';
import { revokeAllUserSessions } from '@/lib/auth/session';
import { AUTH_BODY_MAX_BYTES, normalizeAndValidateEmail } from '@/lib/auth/validation';

/**
 * POST /api/admin/auth/reset-mfa (spec §6.2 — SUPER_ADMIN yetkili MFA sıfırlama).
 *
 * Kimliksiz self-service MFA sıfırlama güvenlik açığı oluşturduğu için
 * yalnızca oturum + MFA + CSRF doğrulanmış SUPER_ADMIN hedef kullanıcının
 * MFA kaydını sıfırlayabilir. Sıfırlama sonrası hedef kullanıcının tüm
 * mevcut oturumları iptal edilir ve fail-closed audit yazılır.
 */
export const POST = withApiHandler(
  { rateLimit: 'adminMutation', methods: ['POST'], maxBodyBytes: AUTH_BODY_MAX_BYTES },
  async ({ request, body, requestContext }) => {
    const auth = await requireRole(request, ['SUPER_ADMIN'], { mutation: true });
    if (!auth.ok) {
      const err = requireRoleErrorResponse(auth);
      return NextResponse.json(err.body, { status: err.status });
    }

    if (!body) {
      return NextResponse.json(
        { error: { code: 'BAD_REQUEST', message: 'Geçersiz istek gövdesi.' } },
        { status: 400 },
      );
    }

    const rawAdminUserId =
      typeof body.adminUserId === 'string' && body.adminUserId.trim().length > 0
        ? body.adminUserId.trim()
        : null;
    const emailResult =
      body.email !== undefined ? normalizeAndValidateEmail(body.email) : null;

    if (!rawAdminUserId && (!emailResult || !emailResult.ok)) {
      return NextResponse.json(
        {
          error: {
            code: 'BAD_REQUEST',
            message: 'Hedef kullanıcı için adminUserId veya geçerli email gereklidir.',
          },
        },
        { status: 400 },
      );
    }

    const user = await prisma.adminUser.findUnique({
      where: rawAdminUserId
        ? { id: rawAdminUserId }
        : { email: (emailResult as { ok: true; email: string }).email },
      select: {
        id: true,
        email: true,
        mfaEnabled: true,
        mfaEnforced: true,
        mfaSecretEncrypted: true,
      },
    });

    if (!user) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: 'Yönetici kullanıcı bulunamadı.' } },
        { status: 404 },
      );
    }

    await prisma.adminUser.update({
      where: { id: user.id },
      data: {
        mfaEnabled: false,
        mfaEnforced: true,
        mfaSecretEncrypted: null,
        lastTotpTimeStep: null,
        lastTotpCodeHash: null,
        lastTotpUsedAt: null,
      },
    });

    await revokeAllUserSessions(user.id);

    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: AUDIT_ACTIONS.UPDATE,
      entityType: 'admin_user',
      entityId: user.id,
      beforeData: { mfaEnabled: user.mfaEnabled },
      afterData: { mfaEnabled: false, mfaReset: true },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });

    if (!audit.ok) {
      await prisma.adminUser.update({
        where: { id: user.id },
        data: {
          mfaEnabled: user.mfaEnabled,
          mfaEnforced: user.mfaEnforced,
          mfaSecretEncrypted: user.mfaSecretEncrypted,
        },
      });
      return NextResponse.json(
        { error: { code: 'AUDIT_FAILED', message: 'İşlem denetim günlüğüne yazılamadı.' } },
        { status: 500 },
      );
    }

    return NextResponse.json({ ok: true }, { status: 200 });
  },
);
