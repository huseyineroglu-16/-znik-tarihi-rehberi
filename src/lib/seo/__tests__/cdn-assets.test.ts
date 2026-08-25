import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * isAllowedCdnUrl — CDN allowlist + dev same-origin fallback testleri
 * (spec §13.7 fail-closed; dev'de /media/public/<key> kabulü).
 */

import { isAllowedCdnUrl } from '../cdn-assets';

const KEY = '2026/11111111-1111-4111-8111-111111111111.png';

describe('isAllowedCdnUrl', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('production: yalnızca https CDN origin kabul (fail-closed değişmez)', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.iznik.example');
    expect(isAllowedCdnUrl(`https://cdn.iznik.example/media/${KEY}`)).toBe(true);
    expect(isAllowedCdnUrl(`https://evil.example/media/${KEY}`)).toBe(false);
    expect(isAllowedCdnUrl(`http://cdn.iznik.example/media/${KEY}`)).toBe(false);
  });

  it('production: dev fallback yolu KABUL EDİLMEZ', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', '');
    expect(isAllowedCdnUrl(`/media/public/${KEY}`)).toBe(false);
  });

  it('development: CDN env yoksa same-origin /media/public/<key> kabul', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', '');
    expect(isAllowedCdnUrl(`/media/public/${KEY}`)).toBe(true);
  });

  it('development: traversal içeren dev yolu reddedilir', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', '');
    expect(isAllowedCdnUrl('/media/public/../../etc/passwd')).toBe(false);
    expect(isAllowedCdnUrl('/media/public/2026/../secret.png')).toBe(false);
    expect(isAllowedCdnUrl('/media/quarantine/2026/11111111-1111-4111-8111-111111111111.png')).toBe(false);
  });

  it('CDN env yok + production dışı olmayan belirsiz durumda dış URL reddedilir', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', '');
    expect(isAllowedCdnUrl('https://evil.example/x.png')).toBe(false);
    expect(isAllowedCdnUrl('')).toBe(false);
    expect(isAllowedCdnUrl(123)).toBe(false);
  });
});
