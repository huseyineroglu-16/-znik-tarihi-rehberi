import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  canonicalOriginOrNull,
  httpsOriginOrNull,
  trustedSiteOrigin,
} from '../site-url';

describe('trustedSiteOrigin (spec §9.6/§13.3; güvenlik incelemesi L-2)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('https URL → origin döner', () => {
    expect(httpsOriginOrNull('https://iznik.example/tr')).toBe('https://iznik.example');
  });

  it('http URL, boş, bozuk değer → null (fail-closed)', () => {
    expect(httpsOriginOrNull('http://iznik.example')).toBeNull();
    expect(httpsOriginOrNull('')).toBeNull();
    expect(httpsOriginOrNull(undefined)).toBeNull();
    expect(httpsOriginOrNull('not-a-url')).toBeNull();
  });

  it('env tanımlıysa trusted origin kullanılır (fallback yok sayılır)', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    expect(trustedSiteOrigin('https://evil.example')).toBe('https://iznik.example');
  });

  it('env tanımsızsa güvenli fallback (dev ortamı davranışı)', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    expect(trustedSiteOrigin('http://localhost:3000')).toBe('http://localhost:3000');
  });

  it('env http ise güvenilir sayılmaz → fallback', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://insecure.example');
    expect(trustedSiteOrigin('https://fallback.example')).toBe('https://fallback.example');
  });
});

// ─────────── Y-1: production'da Host-header fallback KAPALI ───────────

describe('trustedSiteOrigin — Y-1 production fail-closed', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('production + env tanımsız → throw (Host header fallback YOK)', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    expect(() => trustedSiteOrigin('https://evil.example')).toThrow();
  });

  it('production + env http (güvenilmez) → throw', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://insecure.example');
    expect(() => trustedSiteOrigin('https://evil.example')).toThrow();
  });

  it('production + geçerli https env → env origin (fallback yok sayılır)', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    expect(trustedSiteOrigin('https://evil.example')).toBe('https://iznik.example');
  });

  it('production + env tanımlı UYSA DA fallback origin asla kazanamaz', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example/some/path?q=1');
    expect(trustedSiteOrigin('https://evil.example')).toBe('https://iznik.example');
  });
});

describe('canonicalOriginOrNull — metadata yüzeyi (spec §13.3)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('geçerli https env → origin', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    expect(canonicalOriginOrNull()).toBe('https://iznik.example');
  });

  it('env tanımsız/http/bozuk → null (user-controlled canonical ÜRETİLMEZ)', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    expect(canonicalOriginOrNull()).toBeNull();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://insecure.example');
    expect(canonicalOriginOrNull()).toBeNull();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'not-a-url');
    expect(canonicalOriginOrNull()).toBeNull();
  });
});
