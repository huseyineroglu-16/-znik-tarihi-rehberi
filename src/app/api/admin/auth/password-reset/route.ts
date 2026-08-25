import { NextResponse } from 'next/server';
import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '@/lib/db/prisma';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import type { AuditRequestContext } from '@/lib/audit/request-context';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { hashPassword, validatePasswordPolicy } from '@/lib/auth/password';
import { revokeAllUserSessions } from '@/lib/auth/session';
import { AUTH_BODY_MAX_BYTES } from '@/lib/auth/validation';
import { normalizeAndValidateEmail } from '@/lib/auth/validation';

/**
 * POST /api/admin/auth/password-reset (spec §6.2, §8.4 türetilmiş, §8.5).
 *
 * Tek endpoint, iki davranış (body içeriğine göre):
 *  1. { email }            → talep: tek kullanımlık, 30 dk ömürlü token üretir;
 *     DB'de YALNIZCA SHA-256 hash'i saklanır. Yanıt HER ZAMAN generic 200'dir
 *     (kullanıcı numarasyonu yok). Token'ın e-postayla teslimi v1 kapsamı
 *     dışındadır (bkz. route altı NOT).
 *  2. { token, newPassword } → tüketim: token hash eşleşmesi + süre + aktif
 *     kullanıcı koşulları tek atomik updateMany'de uygulanır; kullanılmış/
 *     expired token reddedilir (400). Başarıda parola güncellenir, token
 *     temizlenir (tek kullanımlık) ve TÜM oturumlar iptal edilir.
 *
 * Güvenlik (güvenlik incelemesi H-1):
 *  - withApiHandler: metot kısıtı + payload sınırı + 'passwordReset' rate-limit
 *    kuralı (5 istek / 15 dk, IP bazlı, çok sıkı — e-posta bombardımanı ve
 *    token tahmini için; blok audit'i RATE_LIMIT_BLOCK olarak yazılır).
 *  - Geçersiz/expired token denemeleri de PASSWORD_RESET failure audit'i
 *    alır (§17.1 — saldırı görünürlüğü).
 *
 * Parola politikası: min 12 karakter (§6.2), Argon2id hash.
 */

const RESET_TOKEN_TTL_MINUTES = 30;
const RESET_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/; // 32 byte base64url

const GENERIC_RESET_ERROR = {
  error: {
    code: 'INVALID_RESET_TOKEN',
    message: 'Parola sıfırlama bağlantısı geçersiz veya süresi dolmuş.',
  },
};

function hashResetToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export const POST = withApiHandler(
  { rateLimit: 'passwordReset', methods: ['POST'], maxBodyBytes: AUTH_BODY_MAX_BYTES },
  async ({ body, requestContext }) => {
    if (!body) {
      return NextResponse.json(
        { error: { code: 'BAD_REQUEST', message: 'Geçersiz istek gövdesi.' } },
        { status: 400 },
      );
    }
    const ctx: AuditRequestContext = requestContext;

    /** Token reddi: generic 400 + failure audit (H-1). */
    async function rejectToken(
      step: string,
      actorId: string | null,
    ): Promise<NextResponse> {
      await writeAuditLog({
        actorId,
        action: AUDIT_ACTIONS.PASSWORD_RESET,
        entityType: 'admin_user',
        entityId: actorId,
        afterData: { step },
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        requestId: ctx.requestId,
        result: 'failure',
      });
      return NextResponse.json(GENERIC_RESET_ERROR, { status: 400 });
    }

    // ---- Davranış 1: sıfırlama talebi ----
    if (body.token === undefined) {
      const emailResult = normalizeAndValidateEmail(body.email);
      // Biçim hatalı e-posta da generic 200 alır (numarasyon yok).
      if (emailResult.ok) {
        const user = await prisma.adminUser.findUnique({
          where: { email: emailResult.email },
          select: { id: true, isActive: true },
        });
        if (user?.isActive) {
          const token = randomBytes(32).toString('base64url');
          await prisma.adminUser.update({
            where: { id: user.id },
            data: {
              passwordResetTokenHash: hashResetToken(token),
              passwordResetExpiresAt: new Date(
                Date.now() + RESET_TOKEN_TTL_MINUTES * 60_000,
              ),
            },
          });
          // NOT: Token yanıtta DÖNDÜRÜLMEZ ve log'a YAZILMAZ (secret log yasağı).
          // E-posta teslim altyapısı (SMTP) v1 kapsamı dışındadır; operatör
          // talebi audit ile takip eder.
          await writeAuditLog({
            actorId: user.id,
            action: AUDIT_ACTIONS.PASSWORD_RESET,
            entityType: 'admin_user',
            entityId: user.id,
            afterData: { step: 'requested' },
            ipAddress: ctx.ipAddress,
            userAgent: ctx.userAgent,
            requestId: ctx.requestId,
            result: 'success',
          });
        }
      }
      return NextResponse.json(
        {
          ok: true,
          message:
            'Talep alındı. E-posta adresi sistemde kayıtlıysa sıfırlama bağlantısı gönderilmiştir.',
        },
        { status: 200 },
      );
    }

    // ---- Davranış 2: token tüketimi ----
    const token = body.token;
    const newPassword = body.newPassword;
    if (
      typeof token !== 'string' ||
      !RESET_TOKEN_PATTERN.test(token) ||
      typeof newPassword !== 'string'
    ) {
      // Biçim dışı token: kullanıcı bağlanılamaz → actorId yok.
      return rejectToken('malformed_token_rejected', null);
    }

    const policy = validatePasswordPolicy(newPassword);
    if (!policy.ok) {
      return NextResponse.json(
        {
          error: {
            code: 'WEAK_PASSWORD',
            message: 'Parola en az 12 karakter olmalıdır.',
          },
        },
        { status: 400 },
      );
    }

    const tokenHash = hashResetToken(token);
    const user = await prisma.adminUser.findUnique({
      where: { passwordResetTokenHash: tokenHash },
      select: { id: true, isActive: true, passwordResetExpiresAt: true },
    });

    if (!user || !user.isActive) {
      // H-1: invalid token denemesi de failure audit alır (replay/tahmin
      // saldırısı görünürlüğü). Kullanıcı çözülemediğinden actorId null.
      return rejectToken('invalid_token_rejected', user?.id ?? null);
    }

    const now = new Date();
    const expiresAt = user.passwordResetExpiresAt;
    if (!expiresAt || expiresAt.getTime() <= now.getTime()) {
      // Süresi dolmuş token temizlenir; hash + expiry koşullarıyla yarışan
      // başarılı bir tüketimi geri açamaz (tek kullanımlık yaşam döngüsü).
      await prisma.adminUser.updateMany({
        where: {
          id: user.id,
          passwordResetTokenHash: tokenHash,
          passwordResetExpiresAt: { lte: now },
        },
        data: { passwordResetTokenHash: null, passwordResetExpiresAt: null },
      });
      return rejectToken('expired_token_rejected', user.id);
    }

    const newPasswordHash = await hashPassword(newPassword);
    // Token tüketimi ve parola değişimi tek atomik, koşullu UPDATE'tir. DB'nin
    // satır kilidi sayesinde eşzamanlı isteklerden yalnızca biri count=1 alır;
    // ikinci istek generic token hatasına düşer. Plaintext token hiçbir zaman
    // sorguya/log'a yazılmaz, yalnızca hash'i kullanılır.
    const consumed = await prisma.adminUser.updateMany({
      where: {
        id: user.id,
        isActive: true,
        passwordResetTokenHash: tokenHash,
        passwordResetExpiresAt: { gt: now },
      },
      data: {
        passwordHash: newPasswordHash,
        passwordResetTokenHash: null, // tek kullanımlık: token anında tüketilir
        passwordResetExpiresAt: null,
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });
    if (consumed.count !== 1) {
      // İlk findUnique ile tüketim UPDATE'i arasındaki yarış (replay veya
      // expiry) generic 400 olmalıdır; parola/session işlemi yapılmaz.
      return rejectToken('invalid_token_rejected', user.id);
    }
    // Parola değişti → mevcut oturumların tamamı iptal edilir (§6.2 ruhu).
    await revokeAllUserSessions(user.id);

    const auditResult = await writeAuditLog({
      actorId: user.id,
      action: AUDIT_ACTIONS.PASSWORD_RESET,
      entityType: 'admin_user',
      entityId: user.id,
      afterData: { step: 'completed' },
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      requestId: ctx.requestId,
      result: 'success',
    });
    if (!auditResult.ok) {
      // Fail-closed: parola zaten değişti ve oturumlar iptal edildi (geri alınamaz
      // güvenli yön); ancak izsiz ilerlemeye izin verilmez → istek başarısız
      // bildirilir ve operatör sunucu log'undan durumu görür.
      return NextResponse.json(
        { error: { code: 'RESET_FAILED', message: 'İşlem tamamlanamadı.' } },
        { status: 500 },
      );
    }

    return NextResponse.json({ ok: true }, { status: 200 });
  },
);
