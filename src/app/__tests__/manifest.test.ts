import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import manifestFn from '@/app/manifest';

const manifest = manifestFn();

/**
 * PWA manifest testleri (spec §14.1; §21.8 kapsamı).
 * start_url internal, scope '/', gereksiz izin YOK, ikonlar yerel.
 */

describe('app/manifest.ts (spec §14.1)', () => {
  it('start_url INTERNAL şehir yoludur (varsayılan /iznik)', () => {
    expect(manifest.start_url).toMatch(/^\/[a-z0-9-]+$/);
    expect(manifest.start_url).toBe('/iznik');
  });

  it("scope '/' — uygulama site sınırları içinde kalır", () => {
    expect(manifest.scope).toBe('/');
  });

  it('display standalone', () => {
    expect(manifest.display).toBe('standalone');
  });

  it('gereksiz izin/shortcuts/share_target YOK (minimum yüzey)', () => {
    const raw = JSON.stringify(manifest);
    for (const forbidden of ['permissions', 'shortcuts', 'share_target', 'protocol_handlers']) {
      expect(raw).not.toContain(`"${forbidden}"`);
    }
  });

  it('ikonlar YEREL (self origin) varlıklar ve PNG', () => {
    expect(manifest.icons?.length).toBeGreaterThan(0);
    for (const icon of manifest.icons ?? []) {
      expect(icon.src?.startsWith('/icons/')).toBe(true); // dış domain YOK
      expect(icon.src?.startsWith('http')).toBe(false); // HTTPS-safe local asset
      expect(icon.type).toBe('image/png');
    }
    // İkon dosyaları gerçekten var mı?
    for (const icon of manifest.icons ?? []) {
      const path = resolve(process.cwd(), 'public', icon.src!.replace(/^\//, ''));
      const bytes = readFileSync(path);
      // PNG imzası
      expect(bytes[0]).toBe(0x89);
      expect(bytes.subarray(1, 4).toString('ascii')).toBe('PNG');
    }
  });
});
