import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cdnOriginOrNull,
  filterAllowedCdnUrls,
  isAllowedCdnUrl,
} from '../cdn-assets';
import { safeExternalHttpUrl } from '../safe-external-url';

/**
 * spec §13.7 (og:image/gallery yalnız CDN), §9.5 (href scheme whitelist).
 */
describe('cdn-assets (spec §13.7, §9.1)', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.iznik.example');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('CDN origin https envden türetilir', () => {
    expect(cdnOriginOrNull()).toBe('https://cdn.iznik.example');
  });

  it('CDN URL kabul; başka domain / http / javascript: RED', () => {
    expect(isAllowedCdnUrl('https://cdn.iznik.example/img/a.jpg')).toBe(true);
    expect(isAllowedCdnUrl('https://evil.example/img/a.jpg')).toBe(false);
    expect(isAllowedCdnUrl('http://cdn.iznik.example/img/a.jpg')).toBe(false);
    expect(isAllowedCdnUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedCdnUrl('/relative.jpg')).toBe(false);
    expect(isAllowedCdnUrl('')).toBe(false);
    expect(isAllowedCdnUrl(undefined)).toBe(false);
  });

  it("alt path'li CDN URL kabul (origin eşleşmesi)", () => {
    expect(isAllowedCdnUrl('https://cdn.iznik.example/media/2024/x.webp?v=2')).toBe(
      true,
    );
  });

  it('env tanımsızsa HİÇBİR dış URL güvenli sayılmaz (fail-closed)', () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', '');
    expect(isAllowedCdnUrl('https://cdn.iznik.example/img/a.jpg')).toBe(false);
  });

  it('env http ise fail-closed', () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'http://cdn.iznik.example');
    expect(cdnOriginOrNull()).toBeNull();
    expect(isAllowedCdnUrl('http://cdn.iznik.example/x.jpg')).toBe(false);
  });

  it('filterAllowedCdnUrls yalnız allowlist içindekileri bırakır', () => {
    const filtered = filterAllowedCdnUrls([
      'https://cdn.iznik.example/a.jpg',
      'https://evil.example/b.jpg',
      'javascript:alert(1)',
      null,
      'https://cdn.iznik.example/c.jpg',
    ]);
    expect(filtered).toEqual([
      'https://cdn.iznik.example/a.jpg',
      'https://cdn.iznik.example/c.jpg',
    ]);
  });
});

describe('safeExternalHttpUrl (spec §9.5)', () => {
  it('http/https URLler normalize edilerek kabul', () => {
    expect(safeExternalHttpUrl('https://mekan.example/')).toBe(
      'https://mekan.example/',
    );
    expect(safeExternalHttpUrl('http://mekan.example/menu')).toBe(
      'http://mekan.example/menu',
    );
  });

  it('javascript:, data:, file:, vbscript: RED', () => {
    expect(safeExternalHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeExternalHttpUrl('data:text/html,<script>')).toBeNull();
    expect(safeExternalHttpUrl('file:///etc/passwd')).toBeNull();
    expect(safeExternalHttpUrl('vbscript:msgbox')).toBeNull();
  });

  it('bozuk/boş/aşırı uzun/kontrol karakterli girdi RED', () => {
    expect(safeExternalHttpUrl('not a url')).toBeNull();
    expect(safeExternalHttpUrl('')).toBeNull();
    expect(safeExternalHttpUrl(undefined)).toBeNull();
    expect(safeExternalHttpUrl(`${'https://x.example/'.padEnd(2100, 'a')}`)).toBeNull();
    expect(safeExternalHttpUrl('https://x.example/\u0000')).toBeNull();
  });
});
