import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * LocalFileUploadStorage.publicUrlForKey — dev fallback / prod fail-closed
 * testleri (spec §10.4; CDN env'siz yerel geliştirme).
 *
 *  - CDN env tanımlı (https) → CDN URL'i (tüm ortamlar).
 *  - CDN env'siz + development → same-origin `/media/public/<key>`.
 *  - CDN env'siz + production → THROW (fail-closed: sessiz URL üretimi yok).
 */

import {
  getUploadStorage,
  LocalFileUploadStorage,
  isValidStorageKey,
  setUploadStorageForTests,
} from '../storage';

const KEY = '2026/11111111-1111-4111-8111-111111111111.glb';

describe('LocalFileUploadStorage.publicUrlForKey', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    setUploadStorageForTests(undefined);
  });

  it('CDN env (https) tanımlıysa CDN URL üretir', () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.iznik.example/');
    vi.stubEnv('NODE_ENV', 'development');
    const storage = new LocalFileUploadStorage('/tmp/iznik-test-storage');
    expect(storage.publicUrlForKey(KEY)).toBe(`https://cdn.iznik.example/media/${KEY}`);
  });

  it('dev + CDN env YOK → same-origin /media/public/<key> fallback', () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', '');
    vi.stubEnv('NODE_ENV', 'development');
    const storage = new LocalFileUploadStorage('/tmp/iznik-test-storage');
    expect(storage.publicUrlForKey(KEY)).toBe(`/media/public/${KEY}`);
  });

  it('production + CDN env YOK → fail-closed (throw)', () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', '');
    vi.stubEnv('NODE_ENV', 'production');
    const storage = new LocalFileUploadStorage('/tmp/iznik-test-storage');
    expect(() => storage.publicUrlForKey(KEY)).toThrow(/NEXT_PUBLIC_CDN_BASE_URL/);
  });

  it('production + http (https olmayan) CDN env → fail-closed (throw)', () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'http://insecure.example');
    vi.stubEnv('NODE_ENV', 'production');
    const storage = new LocalFileUploadStorage('/tmp/iznik-test-storage');
    expect(() => storage.publicUrlForKey(KEY)).toThrow();
  });

  it('production factory never falls back to local filesystem', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.iznik.example');
    expect(() => getUploadStorage()).toThrow('Upload storage is not configured.');
  });

  it('geçersiz anahtar her ortamda reddedilir', () => {
    vi.stubEnv('NODE_ENV', 'development');
    const storage = new LocalFileUploadStorage('/tmp/iznik-test-storage');
    expect(() => storage.publicUrlForKey('../../etc/passwd')).toThrow('Invalid storage key.');
  });
});

describe('isValidStorageKey — path traversal yüzeyi', () => {
  it('geçerli anahtar kabul edilir', () => {
    expect(isValidStorageKey(KEY)).toBe(true);
  });

  it.each([
    '../../etc/passwd',
    '2026/../secret.glb',
    '2026/11111111-1111-4111-8111-111111111111.svg',
    '2026/11111111-1111-4111-8111-111111111111.GLB/extra',
    '2026/11111111-1111-4111-8111-111111111111',
    '',
  ])('reddedilir: %s', (bad) => {
    expect(isValidStorageKey(bad)).toBe(false);
  });
});
