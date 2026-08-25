import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  InMemoryRateLimitStore,
  buildRateLimitKey,
  enforceRateLimit,
  enforceNamedRateLimit,
  rateLimitStore,
  resetRateLimitStoreForTests,
  resolveIpKey,
  type RateLimitStore,
} from '../rate-limit';
import type { RateLimitRule } from '../rate-limit.config';
import { getRateLimitRule } from '../rate-limit.config';

const RULE: RateLimitRule = {
  name: 'search',
  limit: 2,
  windowMs: 60_000,
  keyBy: ['ip'],
  auditBlock: false,
};

function makeRequest(headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/api/search', { headers });
}

describe('rate-limit (spec §8.5)', () => {
  beforeEach(() => {
    resetRateLimitStoreForTests();
    vi.unstubAllEnvs();
  });

  it('limit içindekiler geçer, aşan 429 kararı alır + retryAfter', async () => {
    const parts = { ip: '1.2.3.4' };
    const first = await enforceRateLimit(RULE, parts);
    const second = await enforceRateLimit(RULE, parts);
    const third = await enforceRateLimit(RULE, parts);

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(third.ok).toBe(false);
    expect(third.decision?.retryAfterSec).toBeGreaterThan(0);
    expect(third.decision?.retryAfterSec).toBeLessThanOrEqual(60);
  });

  it('farklı anahtarlar izole kovalar kullanır', async () => {
    expect((await enforceRateLimit(RULE, { ip: '1.1.1.1' })).ok).toBe(true);
    expect((await enforceRateLimit(RULE, { ip: '2.2.2.2' })).ok).toBe(true);
    expect((await enforceRateLimit(RULE, { ip: '1.1.1.1' })).ok).toBe(true);
    expect((await enforceRateLimit(RULE, { ip: '1.1.1.1' })).ok).toBe(false);
  });

  it('FAIL-CLOSED: store hata verirse istek reddedilir (Architect risk #4)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failingStore: RateLimitStore = {
      increment: async () => {
        throw new Error('redis unavailable');
      },
    };
    const result = await enforceRateLimit(RULE, { ip: '1.2.3.4' }, failingStore);

    expect(result.ok).toBe(false); // REDDEDİLİR — sınırsız geçiş YOK
    expect(result.decision?.allowed).toBe(false);
    spy.mockRestore();
  });

  it('pencere dolduğunda sayaç sıfırlanır', async () => {
    vi.useFakeTimers();
    const store = new InMemoryRateLimitStore();
    const shortRule = { ...RULE, windowMs: 50 };
    expect((await enforceRateLimit(shortRule, { ip: '3.3.3.3' }, store)).ok).toBe(true);
    expect((await enforceRateLimit(shortRule, { ip: '3.3.3.3' }, store)).ok).toBe(true);
    expect((await enforceRateLimit(shortRule, { ip: '3.3.3.3' }, store)).ok).toBe(false);
    vi.advanceTimersByTime(60);
    expect((await enforceRateLimit(shortRule, { ip: '3.3.3.3' }, store)).ok).toBe(true);
    vi.useRealTimers();
  });

  it('anonymousId + IP kombinasyonlu anahtar (progress/analytics)', async () => {
    const rule = getRateLimitRule('progress');
    expect(rule.keyBy).toContain('anonymousId');
    const key1 = buildRateLimitKey(rule, { ip: '1.2.3.4', anonymousId: 'u-1' });
    const key2 = buildRateLimitKey(rule, { ip: '1.2.3.4', anonymousId: 'u-2' });
    expect(key1).not.toBe(key2);
  });

  it("IP yalnızca trust-proxy açıkken XFF'dan okunur", () => {
    const req = makeRequest({ 'x-forwarded-for': '9.9.9.9' });
    expect(resolveIpKey(req)).toBe('unknown'); // trust proxy kapalı
    vi.stubEnv('RATE_LIMIT_TRUST_PROXY', 'true');
    expect(resolveIpKey(req)).toBe('9.9.9.9');
    // Sahte/malformed XFF yok sayılır.
    expect(resolveIpKey(makeRequest({ 'x-forwarded-for': 'evil host' }))).toBe('unknown');
  });

  it('M-2: XFF anahtarı SAĞDAN elemandan türetilir — istemci spoof’u etkisiz', () => {
    vi.stubEnv('RATE_LIMIT_TRUST_PROXY', 'true');
    // 1.1.1.1 istemcinin kendisinin eklediği spoof; 2.2.2.2 trusted proxy'nin
    // gözlemi. Anahtar 2.2.2.2'den türetilir → 1.1.1.1 ile limit bypass YOK.
    const req = makeRequest({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2' });
    expect(resolveIpKey(req)).toBe('2.2.2.2');
    // Sağdaki eleman geçersizse collective 'unknown' kovası (fail-closed).
    expect(
      resolveIpKey(makeRequest({ 'x-forwarded-for': '1.1.1.1, evil host' })),
    ).toBe('unknown');
  });

  it('env override config-driven limiti değiştirir (§8.5)', async () => {
    vi.stubEnv('RATE_LIMIT_SEARCH_PER_MIN', '1');
    const rule = getRateLimitRule('search');
    expect(rule.limit).toBe(1);
    expect((await enforceNamedRateLimit('search', { ip: '4.4.4.4' })).ok).toBe(true);
    expect((await enforceNamedRateLimit('search', { ip: '4.4.4.4' })).ok).toBe(false);
  });

  it('adminLogin kuralı: çok sıkı + auditBlock açık', () => {
    const rule = getRateLimitRule('adminLogin');
    expect(rule.limit).toBeLessThanOrEqual(5);
    expect(rule.windowMs).toBeGreaterThanOrEqual(15 * 60_000);
    expect(rule.auditBlock).toBe(true);
  });

  it('H-1: passwordReset kuralı: çok sıkı (5/15dk), IP bazlı + auditBlock açık', () => {
    const rule = getRateLimitRule('passwordReset');
    expect(rule.limit).toBeLessThanOrEqual(5);
    expect(rule.windowMs).toBeGreaterThanOrEqual(15 * 60_000);
    expect(rule.keyBy).toEqual(['ip']);
    expect(rule.auditBlock).toBe(true);
  });

  it('kanonik store singleton erişilebilir', () => {
    expect(rateLimitStore).toBeDefined();
    expect(rateLimitStore.increment).toBeInstanceOf(Function);
  });
});
