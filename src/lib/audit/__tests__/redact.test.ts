import { describe, expect, it } from 'vitest';
import {
  REDACTED_PLACEHOLDER,
  REDACT_LIMITS,
  redactAuditData,
} from '../redact';

describe('redactAuditData — pozitif', () => {
  it('hassas olmayan veriyi korur', () => {
    expect(redactAuditData({ name: 'Ayasofya', published: true })).toEqual({
      name: 'Ayasofya',
      published: true,
    });
  });

  it('null/undefined → null', () => {
    expect(redactAuditData(null)).toBeNull();
    expect(redactAuditData(undefined)).toBeNull();
  });

  it('uzun string 200 karaktere kırpılır', () => {
    const long = 'a'.repeat(500);
    const out = redactAuditData({ description: long }) as {
      description: string;
    };
    expect(out.description!.length).toBeLessThanOrEqual(
      REDACT_LIMITS.MAX_STRING_LENGTH + 20, // kırpma işareti payı
    );
    expect(out.description!.startsWith('a'.repeat(200))).toBe(true);
  });

  it('20 alandan fazlası kesilir', () => {
    const input = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [`f${i}`, i]),
    );
    const out = redactAuditData(input) as Record<string, unknown>;
    expect(Object.keys(out).length).toBe(REDACT_LIMITS.MAX_FIELDS + 1);
    expect(out['__truncated__']).toBeDefined();
  });

  it('döngüsel referans işaretlenir ve çökmez', () => {
    const obj: Record<string, unknown> = { name: 'x' };
    obj.self = obj;
    const out = redactAuditData(obj) as Record<string, unknown>;
    expect(out.self).toBe('[CIRCULAR]');
  });
});

describe('redactAuditData — negatif (bypass denemeleri)', () => {
  it('nested secret redakte edilir', () => {
    const out = redactAuditData({
      place: { title: 'Nişan Taşı', mfaSecret: 'JBSWY3DPEHPK3PXP' },
    }) as Record<string, Record<string, unknown>>;
    expect(out.place!.mfaSecret).toBe(REDACTED_PLACEHOLDER);
    expect(JSON.stringify(out)).not.toContain('JBSWY3DPEHPK3PXP');
  });

  it('derin iç içe password redakte edilir', () => {
    const out = redactAuditData({
      a: { b: { c: { d: { e: { password: 'super-secret-pw' } } } } },
    });
    expect(JSON.stringify(out)).not.toContain('super-secret-pw');
    expect(JSON.stringify(out)).toContain(REDACTED_PLACEHOLDER);
  });

  it('dizi içindeki token redakte edilir', () => {
    const out = redactAuditData({
      items: [
        { token: 'abc123', ip: '10.0.0.1' },
        { token: 'def456' },
      ],
    }) as Record<string, Array<Record<string, unknown>>>;
    expect(out.items![0]!.token).toBe(REDACTED_PLACEHOLDER);
    expect(out.items![1]!.token).toBe(REDACTED_PLACEHOLDER);
    expect(JSON.stringify(out)).not.toContain('abc123');
    expect(JSON.stringify(out)).not.toContain('def456');
  });

  it('"session" içeren anahtar (dizi/nesne değeri) tümüyle redakte edilir', () => {
    const out = redactAuditData({
      sessions: [{ token: 'abc123', ip: '10.0.0.1' }],
    }) as Record<string, unknown>;
    expect(out.sessions).toBe(REDACTED_PLACEHOLDER);
    expect(JSON.stringify(out)).not.toContain('abc123');
  });

  it('BÜYÜK HARF alan adı (PASSWORD) yakalanır', () => {
    const out = redactAuditData({
      PASSWORD: 'hunter2',
      User_Authorization: 'Bearer xyz',
    }) as Record<string, unknown>;
    expect(out.PASSWORD).toBe(REDACTED_PLACEHOLDER);
    expect(out.User_Authorization).toBe(REDACTED_PLACEHOLDER);
  });

  it('karışık harf ve alt tireli türevler yakalanır (apiKey, sessionCookie)', () => {
    const out = redactAuditData({
      apiKey: 'k-123',
      sessionCookie: 'sess-1',
      refreshTokenValue: 'rt',
    });
    expect(JSON.stringify(out)).not.toContain('k-123');
    expect(JSON.stringify(out)).not.toContain('sess-1');
    expect(JSON.stringify(out)).not.toContain('"rt"');
  });

  it('hassas anahtarın DEĞERİNE bakılmadan redakte edilir (null/nesne değeri)', () => {
    const out = redactAuditData({
      password: null,
      token: { nested: 'deep-value' },
    }) as Record<string, unknown>;
    expect(out.password).toBe(REDACTED_PLACEHOLDER);
    expect(out.token).toBe(REDACTED_PLACEHOLDER);
    expect(JSON.stringify(out)).not.toContain('deep-value');
  });

  it('20 öğeden uzun dizideki hassas öğeler de redakte kalır', () => {
    const arr = Array.from({ length: 30 }, (_, i) => ({
      idx: i,
      secret: `s-${i}`,
    }));
    const out = redactAuditData({ items: arr });
    expect(JSON.stringify(out)).not.toContain('s-0');
    expect(JSON.stringify(out)).not.toContain('s-29');
  });
});
