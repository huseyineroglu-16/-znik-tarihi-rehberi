import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as OTPAuth from 'otpauth';

vi.mock('@/lib/db/prisma', () => ({
  prisma: { adminUser: { updateMany: vi.fn() } },
}));

import { prisma } from '@/lib/db/prisma';
import {
  PRIVILEGED_ROLES,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  isMfaRequiredForRole,
  isValidTotpCodeFormat,
  verifyAndConsumeTotpCode,
  verifyTotpCode,
} from '../mfa';

const updateManyMock = vi.mocked(prisma.adminUser.updateMany);

function makeTotp(secretBase32: string): OTPAuth.TOTP {
  return new OTPAuth.TOTP({
    issuer: 'Iznik 3D Rehber',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
}

describe('mfa (TOTP + AES-256-GCM, spec §6.2/§7.12)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateManyMock.mockResolvedValue({ count: 1 } as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('secret üretimi: base32 + otpauth URL', () => {
    const { secret, otpauthUrl } = generateTotpSecret('admin@iznik.test');
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    expect(otpauthUrl).toContain('otpauth://totp/');
    expect(otpauthUrl).toContain(encodeURIComponent('admin@iznik.test'));
  });

  it('geçerli TOTP kodu doğrulanır', () => {
    const { secret } = generateTotpSecret('admin@iznik.test');
    const code = makeTotp(secret).generate();
    expect(verifyTotpCode(secret, code)).toBe(true);
  });

  it('yanlış TOTP kodu reddedilir', () => {
    const { secret } = generateTotpSecret('admin@iznik.test');
    const valid = makeTotp(secret).generate();
    const wrong = valid === '000000' ? '111111' : '000000';
    expect(verifyTotpCode(secret, wrong)).toBe(false);
  });

  it('L-1: aynı kod tekrar kullanılamaz — DB-backed atomik replay reddi', async () => {
    const { secret } = generateTotpSecret('replay@iznik.test');
    const code = makeTotp(secret).generate();

    // İlk kullanım: hash farklı → atomik tüketim başarılı.
    updateManyMock.mockResolvedValue({ count: 1 } as never);
    expect(await verifyAndConsumeTotpCode(secret, code, 'admin-1')).toBe(true);
    const where = updateManyMock.mock.calls[0]![0].where as Record<string, unknown>;
    expect(where.id).toBe('admin-1');
    expect(where.OR).toEqual([
      { lastTotpTimeStep: null },
      { lastTotpTimeStep: { lt: expect.any(Number) } },
    ]);
    const data = updateManyMock.mock.calls[0]![0].data as Record<string, unknown>;
    expect(data.lastTotpCodeHash).toEqual(expect.any(String));
    expect(data.lastTotpTimeStep).toEqual(expect.any(Number));

    // Replay: DB koşulu eşleşmedi (count=0) → reddedilir; restart'a rağmen
    // geçerli çünkü state DB'de (lastTotpTimeStep).
    updateManyMock.mockResolvedValue({ count: 0 } as never);
    expect(await verifyAndConsumeTotpCode(secret, code, 'admin-1')).toBe(false);
  });

  it('RFC 6238 replay koruması: aynı kod pencere boyunca (T, T+30sn) tekrar kullanılamaz', async () => {
    const { secret } = generateTotpSecret('future@iznik.test');
    const now = Math.floor(Date.now() / 30_000) * 30_000 + 5_000;
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const totp = makeTotp(secret);
    // Bir SONRAKİ periyot kodu (delta=1, window=1 ile kabul edilir)
    const futureCode = totp.generate({ timestamp: now + 30_000 });
    let storedTimeStep: number | null = null;

    updateManyMock.mockImplementation((async (args: { data: unknown }) => {
      const data = args.data as { lastTotpTimeStep: number };
      const accepted =
        storedTimeStep === null || storedTimeStep < data.lastTotpTimeStep;
      if (accepted) storedTimeStep = data.lastTotpTimeStep;
      return { count: accepted ? 1 : 0 } as never;
    }) as never);

    // Future kodu (T+1) kabul edilir ve aynı adımda tekrar reddedilir
    expect(await verifyAndConsumeTotpCode(secret, futureCode, 'admin-1')).toBe(true);
    expect(await verifyAndConsumeTotpCode(secret, futureCode, 'admin-1')).toBe(false);

    // Zaman 30sn ilerler (T+1): aynı futureCode tekrar gönderildiğinde REPLAY olarak reddedilir
    vi.spyOn(Date, 'now').mockReturnValue(now + 30_000);
    expect(await verifyAndConsumeTotpCode(secret, futureCode, 'admin-1')).toBe(false);

    // Bir periyot daha ilerler (T+2): yeni kod kabul edilir
    vi.spyOn(Date, 'now').mockReturnValue(now + 60_000);
    const laterCode = totp.generate({ timestamp: now + 60_000 });
    expect(await verifyAndConsumeTotpCode(secret, laterCode, 'admin-1')).toBe(true);
    expect(await verifyAndConsumeTotpCode(secret, laterCode, 'admin-1')).toBe(false);
  });

  it('L-1: eski veya eşit zaman adımı kodları reddedilir, strictly yeni adım kabul edilir', async () => {
    const { secret } = generateTotpSecret('same-window@iznik.test');
    const now = Math.floor(Date.now() / 30_000) * 30_000 + 5_000;
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const totp = makeTotp(secret);
    const previousCode = totp.generate({ timestamp: now - 30_000 });
    const currentCode = totp.generate({ timestamp: now });
    let storedTimeStep: number | null = null;

    updateManyMock.mockImplementation((async (args: { data: unknown }) => {
      const data = args.data as { lastTotpTimeStep: number };
      const accepted =
        storedTimeStep === null || storedTimeStep < data.lastTotpTimeStep;
      if (accepted) storedTimeStep = data.lastTotpTimeStep;
      return { count: accepted ? 1 : 0 } as never;
    }) as never);

    // currentCode (step T) kabul edilir
    expect(await verifyAndConsumeTotpCode(secret, currentCode, 'admin-1')).toBe(true);
    // Aynı kod ve önceki adımın kodu (step T-1) reddedilir
    expect(await verifyAndConsumeTotpCode(secret, currentCode, 'admin-1')).toBe(false);
    expect(await verifyAndConsumeTotpCode(secret, previousCode, 'admin-1')).toBe(false);
    // Bir sonraki adımda (step T+1) eski currentCode (delta=-1 -> step T) hâlâ reddedilir
    vi.spyOn(Date, 'now').mockReturnValue(now + 30_000);
    expect(await verifyAndConsumeTotpCode(secret, currentCode, 'admin-1')).toBe(false);
  });

  it('L-1: pencere dışı kod veritabanına hiç yazılmaz (tüketim olmadan red)', async () => {
    const { secret } = generateTotpSecret('window@iznik.test');
    const valid = makeTotp(secret).generate();
    const wrong = valid === '000000' ? '111111' : '000000';
    expect(await verifyAndConsumeTotpCode(secret, wrong, 'admin-1')).toBe(false);
    expect(updateManyMock).not.toHaveBeenCalled();
  });

  it('kod biçim dışı değerler reddedilir (5 hane, harf, vs.)', () => {
    expect(isValidTotpCodeFormat('12345')).toBe(false);
    expect(isValidTotpCodeFormat('12345a')).toBe(false);
    expect(isValidTotpCodeFormat(123456)).toBe(false);
    expect(isValidTotpCodeFormat('123456')).toBe(true);
  });

  it('±1 periyot saat kayması kabul edilir', () => {
    const { secret } = generateTotpSecret('drift@iznik.test');
    const totp = makeTotp(secret);
    // Önceki periyodun kodu (window=1 kabul edilmeli).
    const prevCode = totp.generate({ timestamp: Date.now() - 30_000 });
    expect(verifyTotpCode(secret, prevCode)).toBe(true);
  });

  it('secret AES-256-GCM roundtrip: plaintext DB\'ye girmez', () => {
    const { secret } = generateTotpSecret('enc@iznik.test');
    const encrypted = encryptTotpSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(decryptTotpSecret(encrypted)).toBe(secret);
  });

  it('tampered ciphertext çözülemez (GCM auth tag) — fail-closed', () => {
    const { secret } = generateTotpSecret('tamper@iznik.test');
    const encrypted = encryptTotpSecret(secret);
    const parts = encrypted.split('.');
    const tamperedData = Buffer.from(parts[2]!, 'base64url');
    tamperedData[0] = (tamperedData[0]! + 1) % 256;
    const tampered = [
      parts[0],
      parts[1],
      Buffer.from(tamperedData).toString('base64url'),
    ].join('.');
    expect(decryptTotpSecret(tampered)).toBeNull();
  });

  it('privileged rol seti spec §5.1 ile uyumlu', () => {
    expect([...PRIVILEGED_ROLES].sort()).toEqual(
      ['ANALYST', 'CONTENT_ADMIN', 'EDITOR', 'SPONSOR_MANAGER', 'SUPER_ADMIN', 'TRANSLATOR'].sort(),
    );
    expect(isMfaRequiredForRole('SUPER_ADMIN')).toBe(true);
    expect(isMfaRequiredForRole('ANALYST')).toBe(true); // privileged read-only
    expect(isMfaRequiredForRole('VIEWER')).toBe(false);
  });
});
