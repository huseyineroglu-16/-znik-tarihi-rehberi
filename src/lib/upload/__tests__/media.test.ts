import { describe, expect, it } from 'vitest';

/**
 * extractKeyFromPublicUrl — CDN ve dev same-origin URL biçimlerinden
 * anahtar çıkarımı (unpublish geri-dönüşümü; path traversal yok).
 */

import { extractKeyFromPublicUrl } from '../media';

const KEY = '2026/11111111-1111-4111-8111-111111111111.glb';

describe('extractKeyFromPublicUrl', () => {
  it('CDN URL biçimi (/media/<key>) anahtarı çıkarır', () => {
    expect(extractKeyFromPublicUrl(`https://cdn.iznik.example/media/${KEY}`)).toBe(KEY);
  });

  it('dev same-origin biçimi (/media/public/<key>) anahtarı çıkarır', () => {
    expect(extractKeyFromPublicUrl(`/media/public/${KEY}`)).toBe(KEY);
  });

  it('geçersiz/kaçış içeren URL null döner (fail-closed)', () => {
    expect(extractKeyFromPublicUrl('/media/public/../../etc/passwd')).toBeNull();
    expect(extractKeyFromPublicUrl('/media/2026/not-a-uuid.glb')).toBeNull();
    expect(extractKeyFromPublicUrl('https://evil.example/other/path')).toBeNull();
    expect(extractKeyFromPublicUrl('quarantine://2026/11111111-1111-4111-8111-111111111111.glb')).toBeNull();
  });
});
