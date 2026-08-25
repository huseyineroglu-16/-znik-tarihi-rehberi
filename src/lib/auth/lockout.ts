import { prisma } from '@/lib/db/prisma';

/**
 * Kanonik auth-domain hesap kilitleme politikası (spec §6.2).
 *
 * Sahiplik: auth-rbac (AGENTS.md §4).
 *
 * ⚠ Bu modül YALNIZCA login başarısızlık sayacı + geçici hesap kilitlemedir.
 * Genel amaçlı rate-limit primitifi DEĞİLDİR; api-security (Faz 4) kendi
 * kanonik rate-limit katmanını getirecek ve login endpoint'ine ikinci katman
 * olarak bağlanacaktır. Burada kopya/paralel rate-limit YARATILMAZ.
 *
 * - N başarısız deneme (varsayılan 5) → hesap LOCK_MINUTES (varsayılan 15 dk)
 *   kilitlenir.
 * - Sayaç AdminUser.failedLoginCount üzerinde DB-backed tutulur
 *   (çok instance'da tutarlı; bellek tabanlı DEĞİL).
 */

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const LOGIN_MAX_ATTEMPTS = envInt('ADMIN_LOGIN_MAX_ATTEMPTS', 5);
export const LOGIN_LOCK_MINUTES = envInt('ADMIN_LOGIN_LOCK_MINUTES', 15);

export interface LockoutState {
  isLocked: boolean;
  lockedUntil: Date | null;
  failedLoginCount: number;
}

/** Kullanıcının anlık kilit durumunu hesaplar. */
export function evaluateLockoutState(
  failedLoginCount: number,
  lockedUntil: Date | null,
  now: Date = new Date(),
): LockoutState {
  const isLocked = lockedUntil !== null && lockedUntil > now;
  return { isLocked, lockedUntil, failedLoginCount };
}

/**
 * Başarısız login denemesini ATOMİK kaydeder (güvenlik incelemesi L-5);
 * eşik aşıldıysa hesabı kilitler.
 *
 * Read-then-write YARIŞI YOK: sayaç artışı ve kilit kararı tek UPDATE
 * cümlelerine gömülür (`updateMany` + `increment`) — eşzamanlı denemelerde
 * kayıp/göreli güncelleme (lost update) olamaz.
 *
 *  1. Sayaç eşik-1'in altındaysa → yalnız atomik artış.
 *  2. Sayaç eşik-1'e ulaşmışsa (veya aşmışsa) ve hesap kilitli DEĞİLSE →
 *     artış + kilit TEK sorguda.
 *
 * Kilit eşiği aşıldığında `lockedNow: true` döner (çağıran audit'e yazar).
 */
export async function registerFailedLogin(
  adminUserId: string,
  now: Date = new Date(),
): Promise<{ lockedNow: boolean }> {
  // Adım 1: eşik altında → yalnız sayaç artışı (atomik increment).
  const increment = await prisma.adminUser.updateMany({
    where: { id: adminUserId, failedLoginCount: { lt: LOGIN_MAX_ATTEMPTS - 1 } },
    data: { failedLoginCount: { increment: 1 } },
  });
  if (increment.count > 0) return { lockedNow: false };

  // Adım 2: eşik-1'e ulaşıldı/aşıldı → kilidi de AYNI atomik sorguda set et.
  // Hesap zaten kilitliyse (lockedUntil gelecekte) koşul eşleşmez → kilidi
  // uzatma/yeniden set etme; sayaç da artmaz (no-op, çağıran zaten 401 yolunda).
  const lock = await prisma.adminUser.updateMany({
    where: {
      id: adminUserId,
      failedLoginCount: { gte: LOGIN_MAX_ATTEMPTS - 1 },
      OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }],
    },
    data: {
      failedLoginCount: { increment: 1 },
      lockedUntil: new Date(now.getTime() + LOGIN_LOCK_MINUTES * 60_000),
    },
  });
  return { lockedNow: lock.count > 0 };
}

/** Başarılı loginda sayacı ve kilidi sıfırlar. */
export async function resetLoginFailures(adminUserId: string): Promise<void> {
  await prisma.adminUser.update({
    where: { id: adminUserId },
    data: { failedLoginCount: 0, lockedUntil: null },
  });
}
