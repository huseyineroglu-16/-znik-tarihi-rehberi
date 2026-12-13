import type { AdminRole } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { extractAuditRequestContext } from '@/lib/audit/request-context';
import { ADMIN_SESSION_COOKIE, validateSession, type ValidSession } from './session';
import { validateCsrfRequest } from './csrf';

/**
 * TEK kanonik yetkilendirme primitifi (spec §5.2, §6.3, §6.4, §9.1).
 *
 * Sahiplik: auth-rbac (AGENTS.md §4). Tüm admin API route'ları ve server
 * action'ları yetki kontrolünü BURADAN alır; yerel requireRole/requirePermission
 * kopyası YARATILMAZ (AGENTS.md forbidden).
 *
 * Sıra (default deny):
 *  1. Session doğrulama (token hash + revoked/expire/isActive) → yoksa 401.
 *  2. Rol kontrolü (allowedRoles whitelist) → yetkisizse 403.
 *  3. Mutasyon ise CSRF doğrulaması (double-submit + HMAC) → geçersizse 403.
 *  4. Opsiyonel cityAccess kontrolü (SUPER_ADMIN her şehre erişir) → yoksa 403.
 *
 * Her reddinde kanonik writeAuditLog ile `failed_authorization` audit olayı
 * yazılır (spec §17.1). Audit yazımı başarısız olsa bile istek REDDEDİLİR
 * (fail-closed); writeAuditLog'un { ok: false } sözleşmesi gereği privileged
 * mutasyon asla ilerletilmez.
 */

export interface RequireRoleOptions {
  /** State değiştiren istek → CSRF doğrulaması zorunlu (spec §6.4). */
  mutation?: boolean;
  /** Şehir kapsamlı erişim gerekiyorsa cityId (spec §5.2/§6.3). */
  cityId?: string;
}

export type RequireRoleResult =
  | { ok: true; session: ValidSession }
  | {
      ok: false;
      status: 401 | 403;
      code:
        | 'UNAUTHENTICATED'
        | 'FORBIDDEN_ROLE'
        | 'CSRF_FAILED'
        | 'FORBIDDEN_CITY';
    };

export interface AuthorizedRequestLike {
  method: string;
  headers: {
    get(name: string): string | null;
  };
  cookies?: {
    get(name: string): { value: string } | undefined;
  };
}

/** Audit bağlamını çıkarıp failed_authorization olayını yazar (best-effort değil — sonuç döner). */
async function auditAuthorizationFailure(
  request: AuthorizedRequestLike,
  session: ValidSession | null,
  code: string,
): Promise<void> {
  await writeAuditLog({
    actorId: session?.adminUserId ?? null,
    action: AUDIT_ACTIONS.FAILED_AUTHORIZATION,
    entityType: 'admin_authorization',
    afterData: { code },
    ipAddress: extractAuditRequestContext(request as Request).ipAddress,
    userAgent: request.headers.get('user-agent'),
    result: 'failure',
  });
}

/**
 * Kanonik yetki kontrolü. Başarısızlıkta audit yazar ve 401/403 sonucu döner;
 * çağıran route sonucu doğrudan JSON hata yanıtına çevirmelidir (bkz.
 * `requireRoleResponse`).
 */
export async function requireRole(
  request: AuthorizedRequestLike,
  allowedRoles: readonly AdminRole[],
  options: RequireRoleOptions = {},
): Promise<RequireRoleResult> {
  // 1) Session doğrulama — oturumsuz → 401.
  const token = request.cookies?.get(ADMIN_SESSION_COOKIE)?.value;
  const validated = await validateSession(token);
  if (!validated.ok) {
    await auditAuthorizationFailure(request, null, 'UNAUTHENTICATED');
    return { ok: false, status: 401, code: 'UNAUTHENTICATED' };
  }
  const session = validated.session;

  // 2) Rol kontrolü — default deny (spec §5.2).
  if (!allowedRoles.includes(session.user.role)) {
    await auditAuthorizationFailure(request, session, 'FORBIDDEN_ROLE');
    return { ok: false, status: 403, code: 'FORBIDDEN_ROLE' };
  }

  // 3) CSRF — mutasyonlarda zorunlu (spec §6.4).
  if (options.mutation) {
    const csrf = validateCsrfRequest(request);
    if (!csrf.ok) {
      await auditAuthorizationFailure(request, session, 'CSRF_FAILED');
      return { ok: false, status: 403, code: 'CSRF_FAILED' };
    }
  }

  // 4) City-scoped erişim (spec §5.2/§6.3).
  if (options.cityId !== undefined) {
    const hasAccess = await requireCityAccess(session.adminUserId, session.user.role, options.cityId);
    if (!hasAccess) {
      await auditAuthorizationFailure(request, session, 'FORBIDDEN_CITY');
      return { ok: false, status: 403, code: 'FORBIDDEN_CITY' };
    }
  }

  return { ok: true, session };
}

/**
 * Şehir kapsamlı erişim kontrolü (spec §5.2/§6.3 — server-side enforce).
 * SUPER_ADMIN her şehre erişir; diğer roller AdminUserCityAccess kaydıyla.
 */
export async function requireCityAccess(
  adminUserId: string,
  role: AdminRole,
  cityId: string,
): Promise<boolean> {
  if (role === 'SUPER_ADMIN') return true;
  const access = await prisma.adminUserCityAccess.findUnique({
    where: { adminUserId_cityId: { adminUserId, cityId } },
    select: { cityId: true },
  });
  return access !== null;
}

/**
 * İki aşamalı yetkilendirme (Faz 2): DB okuması ÖNCESİ Faz 1 `requireRole`
 * çağrıldıktan sonra yüklenen kaydın `cityId` erişimini denetler; yetkisizse
 * aynı `failed_authorization` audit olayını yazar (404 existence oracle önlenir).
 */
export async function requireSessionCityAccess(
  request: AuthorizedRequestLike,
  session: ValidSession,
  cityId: string,
): Promise<RequireRoleResult> {
  const hasAccess = await requireCityAccess(
    session.adminUserId,
    session.user.role,
    cityId,
  );
  if (!hasAccess) {
    await auditAuthorizationFailure(request, session, 'FORBIDDEN_CITY');
    return { ok: false, status: 403, code: 'FORBIDDEN_CITY' };
  }
  return { ok: true, session };
}

/** requireRole hata sonucunu tutarlı API hata formatına çevirir (spec §8.2). */
export function requireRoleErrorResponse(result: Extract<RequireRoleResult, { ok: false }>): {
  status: number;
  body: {
    error: {
      code: string;
      message: string;
    };
  };
} {
  const messages: Record<string, string> = {
    UNAUTHENTICATED: 'Oturum bulunamadı veya süresi doldu.',
    FORBIDDEN_ROLE: 'Bu işlem için yetkiniz yok.',
    CSRF_FAILED: 'Güvenlik doğrulaması başarısız (CSRF).',
    FORBIDDEN_CITY: 'Bu şehir için erişim yetkiniz yok.',
  };
  return {
    status: result.status,
    body: {
      error: {
        code: result.code,
        message: messages[result.code] ?? 'İstek reddedildi.',
      },
    },
  };
}
