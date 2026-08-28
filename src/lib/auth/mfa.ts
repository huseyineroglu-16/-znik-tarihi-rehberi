import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import * as OTPAuth from 'otpauth';
import type { AdminRole } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';

/**
 * Kanonik MFA (TOTP) modülü (spec §6.2: privileged roller için MFA zorunlu).
 *
 * Sahiplik: auth-rbac (AGENTS.md §4).
 *
 * - TOTP: RFC 6238, SHA-1 (authenticator uygulamalarıyla uyumlu), 6 hane,
 *   30 sn periyot. Doğrulama ±1 periyot pencere kabul eder (saat kayması).
 * - Secret DB'de ASLA plaintext tutulmaz: TOTP_SECRET_ENCRYPTION_KEY ile
 *   AES-256-GCM şifreli saklanır (spec §7.12).
 * - Secret/otpauth URL asla audit log'a yazılmaz (redact zaten yakalar).
 */

/** Privileged roller — spec §6.2 "MFA tüm privileged roller için zorunludur". */
export const PRIVILEGED_ROLES: ReadonlySet<AdminRole> = new Set<AdminRole>([
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'EDITOR',
  'TRANSLATOR',
  'SPONSOR_MANAGER',
  'ANALYST',
  // VIEWER yalnızca görüntüleme rolüdür (spec §5.1) → privileged DEĞİL.
]);

/** Rolün MFA zorunlu tuttuğu privileged rol olup olmadığı. */
export function isMfaRequiredForRole(role: AdminRole): boolean {
  return PRIVILEGED_ROLES.has(role);
}

// ---- AES-256-GCM secret şifreleme (spec §7.12) ----

/** 32 byte (256-bit) anahtar beklenir; base64 veya hex kabul edilir. */
function getEncryptionKey(): Buffer {
  const raw = process.env.TOTP_SECRET_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error('TOTP_SECRET_ENCRYPTION_KEY is not configured.');
  }
  let key: Buffer | null = null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    key = Buffer.from(raw, 'hex');
  } else {
    try {
      key = Buffer.from(raw, 'base64');
    } catch {
      key = null;
    }
  }
  if (!key || key.length !== 32) {
    throw new Error(
      'TOTP_SECRET_ENCRYPTION_KEY must be a 32-byte value (base64 or 64-char hex).',
    );
  }
  return key;
}

/** TOTP secret'ı AES-256-GCM ile şifreler → `iv.tag.ciphertext` (base64url). */
export function encryptTotpSecret(secret: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(secret, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    iv.toString('base64url'),
    tag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

/** Şifreli TOTP secret'ı çözer; bozuk/tampered değerlerde null döner (fail-closed). */
export function decryptTotpSecret(encrypted: string): string | null {
  try {
    const [ivPart, tagPart, dataPart] = encrypted.split('.');
    if (!ivPart || !tagPart || !dataPart) return null;
    const key = getEncryptionKey();
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivPart, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(dataPart, 'base64url')),
      decipher.final(),
    ]);
    return plaintext.toString('utf8');
  } catch {
    // GCM auth tag doğrulaması başarısız → bozuk ya da müdahale edilmiş veri.
    return null;
  }
}

// ---- TOTP üretimi / doğrulama ----

const TOTP_ISSUER = 'Iznik 3D Rehber';
const TOTP_PERIOD_SECONDS = 30;

/** Yeni TOTP secret üretir (base32) ve authenticator URL'sini döner. */
export function generateTotpSecret(accountEmail: string): {
  secret: string;
  otpauthUrl: string;
} {
  const secret = new OTPAuth.Secret({ size: 20 }); // 160-bit
  const totp = new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label: accountEmail,
    algorithm: 'SHA1', // authenticator uyumluluğu (RFC 6238 yaygın varsayılan)
    digits: 6,
    period: 30,
    secret,
  });
  return { secret: secret.base32, otpauthUrl: totp.toString() };
}

function buildTotp(secretBase32: string): OTPAuth.TOTP {
  return new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
}

/** Kodun 6 hanelik sayı biçiminde olduğunu doğrular (input validation). */
export function isValidTotpCodeFormat(code: unknown): code is string {
  return typeof code === 'string' && /^\d{6}$/.test(code);
}

/**
 * TOTP kodunu ±1 periyot pencere ile doğrular (pencere kontrolü — saf).
 * Replay koruması içermez; üretim kullanımı için `verifyAndConsumeTotpCode`.
 */
export function verifyTotpCode(secretBase32: string, code: string): boolean {
  return validateTotpCode(secretBase32, code, Date.now()) !== null;
}

/**
 * Doğrulanan kodun current counter'a göre delta'sını döner. Timestamp tek
 * kez alınır; doğrulama ile DB'ye yazılan counter bir periyot sınırında
 * birbirinden kopmaz.
 */
function validateTotpCode(
  secretBase32: string,
  code: string,
  timestamp: number,
): number | null {
  if (!isValidTotpCodeFormat(code)) return null;
  try {
    const totp = buildTotp(secretBase32);
    // otpauth `validate` window=1 → önceki/mevcut/sonraki periyot kabulü,
    // eşleşen periyot delta'sını döner, eşleşmezse null.
    return totp.validate({ token: code, timestamp, window: 1 });
  } catch {
    // Invalid/tampered secret material must fail closed.
    return null;
  }
}

/**
 * DB-backed TOTP doğrulama + TEK KULLANIM atomik tüketim (L-1).
 *
 * Replay koruması AdminUser.lastTotpTimeStep üzerinde tutulur:
 *  - Kod ±1 pencere kontrolünden geçerse eşleşen RFC 6238 counter hesaplanır.
 *  - Kabul edilen kod ne olursa olsun, bir SONRAKİ zaman adımı
 *    (currentTimeStep + 1) saklanır. Böylece window=1 ile gelen bir "gelecek"
 *    periyot kodu (delta=1) sonraki girişi kit-lemez.
 *  - Yalnızca `lastTotpTimeStep` değerinden BÜYÜK counter atomik UPDATE ile
 *    tüketilir (`updateMany` tek cümle). Böylece aynı/eşit ve daha eski
 *    timestep kodları, ayrıca eşzamanlı replay denemeleri reddedilir.
 *  - lastTotpCodeHash geriye dönük korelasyon için birlikte saklanır; karar
 *    yalnızca hash farklılığına dayanmaz.
 *  - Süreç restart'ında da geçerli (bellek-içi state YOK).
 *  - Kod zaten kullanılmışsa (count=0) → replay reddi.
 */
export async function verifyAndConsumeTotpCode(
  secretBase32: string,
  code: string,
  adminUserId: string,
): Promise<boolean> {
  const timestamp = Date.now();
  const delta = validateTotpCode(secretBase32, code, timestamp);
  if (delta === null) return false;

  const currentTimeStep = Math.floor(timestamp / 1000 / TOTP_PERIOD_SECONDS);
  // ÖNEMLİ: delta=1 (gelecek periyot) kabul edilse bile, bir sonraki
  // beklenen adım her zaman currentTimeStep + 1'dir. Böylece "future-lock"
  // önlenir: delta=1 ile kaydedilen future adım bir sonraki girişi engellemez.
  const nextExpectedTimeStep = currentTimeStep + 1;

  const codeHash = createHash('sha256')
    .update(`${adminUserId}:${code}`)
    .digest('hex');

  const consumed = await prisma.adminUser.updateMany({
    where: {
      id: adminUserId,
      OR: [
        { lastTotpTimeStep: null },
        { lastTotpTimeStep: { lt: nextExpectedTimeStep } },
      ],
    },
    data: {
      lastTotpCodeHash: codeHash,
      lastTotpTimeStep: nextExpectedTimeStep,
      lastTotpUsedAt: new Date(timestamp),
    },
  });
  return consumed.count === 1;
}

/** timingSafeEqual için sabit uzunluklu karşılaştırma yardımcısı. */
export function safeEqual(a: string, b: string): boolean {
  const bufA = createHash('sha256').update(a).digest();
  const bufB = createHash('sha256').update(b).digest();
  return timingSafeEqual(bufA, bufB);
}
