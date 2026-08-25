import { describe, expect, it } from 'vitest';
import {
  PASSWORD_MIN_LENGTH,
  getDummyPasswordHash,
  hashPassword,
  validatePasswordPolicy,
  verifyPassword,
} from '../password';

describe('password (Argon2id + politika, spec §6.2)', () => {
  it('hash/verify happy path', async () => {
    const hash = await hashPassword('cok-gizli-parola-123');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    await expect(verifyPassword('cok-gizli-parola-123', hash)).resolves.toBe(true);
    await expect(verifyPassword('yanlis-parola-123', hash)).resolves.toBe(false);
  });

  it('aynı parola farklı hash üretir (salt)', async () => {
    const a = await hashPassword('cok-gizli-parola-123');
    const b = await hashPassword('cok-gizli-parola-123');
    expect(a).not.toEqual(b);
  });

  it('min 12 karakter politikası', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(12);
    expect(validatePasswordPolicy('kisa-parola')).toEqual({ ok: false, reason: 'TOO_SHORT' });
    expect(validatePasswordPolicy('12345678901')).toEqual({ ok: false, reason: 'TOO_SHORT' }); // 11 karakter
    expect(validatePasswordPolicy('tam-12-karakter')).toEqual({ ok: true });
  });

  it('aşırı uzun / tip hatalı parola reddedilir', () => {
    expect(validatePasswordPolicy('x'.repeat(257))).toEqual({ ok: false, reason: 'TOO_LONG' });
    expect(validatePasswordPolicy(123456789012)).toEqual({ ok: false, reason: 'INVALID_TYPE' });
    expect(validatePasswordPolicy(null)).toEqual({ ok: false, reason: 'INVALID_TYPE' });
  });

  it('getDummyPasswordHash geçerli Argon2id hash üretir (timing eşitleme)', async () => {
    const dummyHash = await getDummyPasswordHash();
    expect(dummyHash.startsWith('$argon2id$')).toBe(true);
    // Dummy hash üzerinden verify çalışabilir (hata fırlatmaz).
    await expect(
      verifyPassword('herhangi-bir-parola', dummyHash),
    ).resolves.toBe(false);
  });
});
