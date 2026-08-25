import { createHash, randomBytes } from 'node:crypto';
import type { Prisma, AdminRole } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { isMfaRequiredForRole } from './mfa';

/**
 * Kanonik DB-backed admin oturum katmanı (spec §6.2, §9.1).
 *
 * Sahiplik: auth-rbac (AGENTS.md §4). Session mantığının ikinci bir
 * implementasyonu YARATILMAZ; tüm admin oturum işlemleri bu modülden geçer.
 *
 * - Token: 256-bit random; DB'de YALNIZCA SHA-256 hash'i tutulur.
 * - Cookie: `iznik_admin_session`, HttpOnly, Secure (prod), SameSite=Lax.
 * - Idle timeout: ADMIN_SESSION_IDLE_MINUTES (varsayılan 30 dk).
 * - Absolute timeout: ADMIN_SESSION_ABSOLUTE_HOURS (varsayılan 8 saat).
 * - validateSession her doğrulamada güncel kullanıcı aktiflik/MFA politikasını
 *   uygular; başarılı doğrulamada idle süresini kaydırır (sliding renewal),
 *   absolute sınırı asla aşılmaz.
 * - Pasifleştirilen admin'in oturumu validateSession'da anında düşer (§5.2/§6.2).
 */

export const ADMIN_SESSION_COOKIE = 'iznik_admin_session';

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const SESSION_IDLE_MINUTES = envInt('ADMIN_SESSION_IDLE_MINUTES', 30);
export const SESSION_ABSOLUTE_HOURS = envInt('ADMIN_SESSION_ABSOLUTE_HOURS', 8);

/** 256-bit token üretir (base64url, 43 karakter). */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Token'ın DB'de saklanan SHA-256 hash'i. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  isActive: boolean;
  mfaEnabled: boolean;
  mfaEnforced: boolean;
}

export interface ValidSession {
  sessionId: string;
  adminUserId: string;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  user: SessionUser;
}

export type ValidateSessionResult =
  | { ok: true; session: ValidSession }
  | {
      ok: false;
      reason:
        | 'NO_TOKEN'
        | 'NOT_FOUND'
        | 'REVOKED'
        | 'IDLE_EXPIRED'
        | 'ABSOLUTE_EXPIRED'
        | 'USER_INACTIVE'
        | 'MFA_REQUIRED';
    };

export interface CreateSessionInput {
  adminUserId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}

/** Yeni oturum oluşturur; token yalnızca çağırana döner, DB'ye hash'i yazılır. */
export async function createSession(
  input: CreateSessionInput,
): Promise<{ token: string; sessionId: string; idleExpiresAt: Date; absoluteExpiresAt: Date }> {
  const token = generateSessionToken();
  const now = Date.now();
  const idleExpiresAt = new Date(now + SESSION_IDLE_MINUTES * 60_000);
  const absoluteExpiresAt = new Date(now + SESSION_ABSOLUTE_HOURS * 3_600_000);

  const created = await prisma.adminSession.create({
    data: {
      adminUserId: input.adminUserId,
      tokenHash: hashSessionToken(token),
      idleExpiresAt,
      absoluteExpiresAt,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    },
    select: { id: true },
  });

  return { token, sessionId: created.id, idleExpiresAt, absoluteExpiresAt };
}

/**
 * Oturumu doğrular:
 * token hash eşleşmesi + revoked/expire kontrolleri + kullanıcının aktifliği.
 * Privileged kullanıcıların MFA durumu her doğrulamada yeniden kontrol edilir;
 * MFA migration/role değişiklikleri sonrasında eski session'lar bu sayede
 * kullanılamaz ve server-side revoke edilir. Geçerli oturumda idle süresi
 * kaydırılır (absolute sınırı aşmadan).
 */
export async function validateSession(
  token: string | undefined | null,
): Promise<ValidateSessionResult> {
  if (!token || token.length === 0) return { ok: false, reason: 'NO_TOKEN' };

  const record = await prisma.adminSession.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: {
      adminUser: {
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          mfaEnabled: true,
          mfaEnforced: true,
        },
      },
    },
  });

  if (!record) return { ok: false, reason: 'NOT_FOUND' };
  if (record.revokedAt) return { ok: false, reason: 'REVOKED' };
  if (!record.adminUser.isActive) {
    // §5.2: pasifleştirilen admin anında düşer.
    return { ok: false, reason: 'USER_INACTIVE' };
  }

  // §6.2: MFA tüm privileged roller için zorunludur. Bu kontrol session
  // oluşturulurken yapılan kontrolden ayrı olarak her istekte güncel DB
  // durumunu bağlar; role/MFA state değişiklikleri eski session'ı açık
  // bırakmaz. VIEWER'ın mevcut opt-in politikası korunur.
  if (
    isMfaRequiredForRole(record.adminUser.role) &&
    (!record.adminUser.mfaEnabled || !record.adminUser.mfaEnforced)
  ) {
    await revokeSession(token);
    return { ok: false, reason: 'MFA_REQUIRED' };
  }

  const now = new Date();
  if (record.idleExpiresAt <= now) return { ok: false, reason: 'IDLE_EXPIRED' };
  if (record.absoluteExpiresAt <= now) {
    return { ok: false, reason: 'ABSOLUTE_EXPIRED' };
  }

  // Sliding renewal: idle süresini kaydır; absolute sınırını aşma.
  const renewedIdle = new Date(
    Math.min(
      now.getTime() + SESSION_IDLE_MINUTES * 60_000,
      record.absoluteExpiresAt.getTime(),
    ),
  );
  await prisma.adminSession.update({
    where: { id: record.id },
    data: { idleExpiresAt: renewedIdle },
  });

  return {
    ok: true,
    session: {
      sessionId: record.id,
      adminUserId: record.adminUser.id,
      idleExpiresAt: renewedIdle,
      absoluteExpiresAt: record.absoluteExpiresAt,
      user: record.adminUser,
    },
  };
}

/** Tek oturumu iptal eder (server-side invalidation, spec §6.2). */
export async function revokeSession(token: string): Promise<void> {
  await prisma.adminSession.updateMany({
    where: { tokenHash: hashSessionToken(token), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** Kullanıcının TÜM aktif oturumlarını iptal eder (§5.2 pasifleştirme/parola reseti). */
export async function revokeAllUserSessions(adminUserId: string): Promise<void> {
  await prisma.adminSession.updateMany({
    where: { adminUserId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

// ---- Cookie yardımcıları (HttpOnly; token localStorage'a ASLA yazılmaz) ----

export interface SessionCookieAttributes {
  name: typeof ADMIN_SESSION_COOKIE;
  value: string;
  httpOnly: true;
  secure: boolean;
  sameSite: 'lax';
  path: '/';
  expires: Date;
}

/** Oturum cookie'si attribute set'i (NextResponse.cookies.set'e verilir). */
export function buildSessionCookie(token: string, absoluteExpiresAt: Date): SessionCookieAttributes {
  return {
    name: ADMIN_SESSION_COOKIE,
    value: token,
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: 'lax',
    path: '/',
    expires: absoluteExpiresAt,
  };
}

/** Oturum cookie'sini temizlemek için attribute set'i. */
export function buildSessionCookieClear(): SessionCookieAttributes {
  return {
    name: ADMIN_SESSION_COOKIE,
    value: '',
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: 'lax',
    path: '/',
    expires: new Date(0),
  };
}

/** Tip yardımcısı: Prisma include tipi (test mock'larıyla uyum için). */
export type SessionRecordWithUser = Prisma.AdminSessionGetPayload<{
  include: { adminUser: true };
}>;
