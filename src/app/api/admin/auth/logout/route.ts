import { NextResponse } from 'next/server';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { extractAuditRequestContext } from '@/lib/audit/request-context';
import { ADMIN_SESSION_COOKIE, buildSessionCookieClear, revokeSession } from '@/lib/auth/session';
import { requireRole, requireRoleErrorResponse } from '@/lib/auth/requireRole';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import type { AdminRole } from '@prisma/client';

/**
 * POST /api/admin/auth/logout (spec §6.2, §8.4 türetilmiş).
 *
 * - Oturum gerektirir (tüm roller) ve mutasyon olduğundan CSRF doğrulanır.
 * - Server-side invalidation: AdminSession.revokedAt set edilir; cookie
 *   temizlenir. Token localStorage'da hiç tutulmadığından client'ta kalıntı
 *   yoktur.
 * - Audit(logout) yazılamasa bile iptal İLERLETİLİR: logout güvenli yöne
 *   (oturum kapanışı) yapılan mutasyondur; fail-closed sözleşmesinin amacı
 *   privileged mutasyonun izsiz ilerlemesini önlemektir — burada izsiz kalan
 *   şey yalnızca log kaydıdır ve sunucu log'una hata düşer.
 */

const ALL_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'EDITOR',
  'TRANSLATOR',
  'SPONSOR_MANAGER',
  'ANALYST',
  'VIEWER',
];

export const POST = withApiHandler(
  {
    rateLimit: 'adminMutation',
    methods: ['POST'],
  },
  async ({ request }) => {
    const auth = await requireRole(request, ALL_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
    if (token) {
      await revokeSession(token);
    }

    const ctx = extractAuditRequestContext(request);
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: AUDIT_ACTIONS.LOGOUT,
      entityType: 'admin_user',
      entityId: auth.session.adminUserId,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      requestId: ctx.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      // Logout is already moving to the safe state: the server-side session
      // was revoked above. Do not restore it when audit persistence fails.
      console.error('[auth] logout audit could not be persisted');
    }

    const response = NextResponse.json({ ok: true }, { status: 200 });
    response.cookies.set(buildSessionCookieClear());
    return response;
  },
);
