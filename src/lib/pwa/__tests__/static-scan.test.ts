import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Statik mimari tarama (spec §15.4; görev kabul kriteri 6).
 *
 * Bileşen/sayfa katmanında doğrudan browser API kullanımı YASAK:
 *  - `navigator.` yalnızca provider adapter'larında ve lib/pwa'da (SW kaydı
 *    PWA yaşam döngüsüdür, §15.2 provider listesi dışında ayrı yüzeydir).
 *  - `localStorage.`/`indexedDB.` erişimi yalnızca storage adapter'ında.
 *  - `mapbox-gl` import'u (varsayılan build VE `mapbox-gl/dist/mapbox-gl-csp`
 *    CSP build) yalnızca Mapbox provider sınırında (adapter + procedural layer;
 *    MapLibre geçişi hard kuralı; tip shim `src/types/mapbox-gl-csp.d.ts` yalnızca adapter'ın CSP
 *    build import'una tip sağlar — runtime coupling YOK).
 *  - `new Audio` yalnızca audio adapter'ında; Notification API yalnızca
 *    notification/platform adapter'larında (feature detection).
 *
 * Yorum satırları ayıklanır — yalnızca GERÇEK kod kullanımı ihlal sayılır.
 */

const ROOT = resolve(process.cwd(), 'src');

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

/** Blok + satır yorumlarını ayıklar (string içindekiler nadiren sorun; tarama amaçlı yeterli). */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"])\/\/[^\n]*/g, '$1');
}

const allFiles = walk(ROOT).filter((file) => !file.includes('__tests__'));

function rel(file: string): string {
  return file.replace(ROOT + '/', '');
}

describe('statik tarama: provider soyutlaması ihlalleri (spec §15.4)', () => {
  it('bileşen/sayfa katmanında doğrudan navigator. KULLANIMI YOK', () => {
    const violations: string[] = [];
    for (const file of allFiles) {
      const r = rel(file);
      // Adapter dizinleri ve lib/pwa (SW kaydı) muaf
      if (r.startsWith('lib/providers/') || r.startsWith('lib/pwa/')) continue;
      if (/\bnavigator\s*\./.test(stripComments(readFileSync(file, 'utf8')))) {
        violations.push(r);
      }
    }
    expect(violations, `navigator. kullanan dosyalar: ${violations.join(', ')}`).toEqual([]);
  });

  it('localStorage./indexedDB. ERİŞİMİ yalnızca storage adapter dosyasında', () => {
    const violations: string[] = [];
    for (const file of allFiles) {
      const r = rel(file);
      if (r.startsWith('lib/providers/storage/')) continue;
      const code = stripComments(readFileSync(file, 'utf8'));
      if (/\blocalStorage\s*\.|\bindexedDB\s*\./.test(code)) {
        violations.push(r);
      }
    }
    expect(violations, `localStorage/indexedDB erişimi: ${violations.join(', ')}`).toEqual([]);
  });

  it('mapbox-gl importu (varsayılan VE CSP build) YALNIZCA Mapbox provider sınırında (MapLibre geçiş kuralı)', () => {
    const ADAPTERS = new Set([
      'lib/providers/map/mapbox/mapbox-adapter.ts',
      'lib/providers/map/mapbox/procedural-cube-layer.ts',
    ]);
    // Tip shim: adapter'ın `mapbox-gl/dist/mapbox-gl-csp` import'una tip
    // yönlendirmesi sağlar (paket CSP build için .d.ts sunmaz). Ambient
    // .d.ts'tir — runtime/bundle coupling'i YOKTUR; yalnızca bu amaçla muaf.
    const TYPE_SHIM = 'types/mapbox-gl-csp.d.ts';
    const violations: string[] = [];
    for (const file of allFiles) {
      const r = rel(file);
      if (ADAPTERS.has(r) || r === TYPE_SHIM) continue;
      // Hem bare `mapbox-gl` hem `mapbox-gl/...` alt yolları (CSP build,
      // CSS vb.) yakalanır.
      if (/from\s+['"]mapbox-gl(?:\/[^'"]*)?['"]/.test(readFileSync(file, 'utf8'))) {
        violations.push(r);
      }
    }
    expect(violations, `mapbox-gl import eden dosyalar: ${violations.join(', ')}`).toEqual([]);
  });

  it('mapbox adapter CSP build kullanır (blob worker YASAK — worker-src self, spec §9.4)', () => {
    const ADAPTER = join(ROOT, 'lib/providers/map/mapbox/mapbox-adapter.ts');
    const code = readFileSync(ADAPTER, 'utf8');
    // Varsayılan build Web Worker'ı Blob URL'den oluşturur → `worker-src
    // 'self'` altında ENGELLENİR → harita yüklenmez. Adapter CSP build'i
    // import etmeli ve worker'ı SABİT same-origin path'e yönlendirmelidir.
    expect(code).toMatch(/from\s+['"]mapbox-gl\/dist\/mapbox-gl-csp['"]/);
    expect(code).not.toMatch(/from\s+['"]mapbox-gl['"]/);
    // workerUrl SABİT same-origin literal'e kilitlenir (dış girdi YASAK);
    // regex yalnızca bu literal eşleşmesine izin verir.
    expect(code).toMatch(/mapboxgl\.workerUrl\s*=\s*['"]\/mapbox-gl-csp-worker\.js['"]/);
  });

  it('uploaded GLB Mapbox contextinde parse edilmez; three import sınırı korunur', () => {
    const violations: string[] = [];
    // Tarama kuralının kendisi yasak sembolü source tree'ye sokmasın.
    const loaderName = ['GL', 'TFLoader'].join('');
    const modelGlbExpression = ['model', 'glbUrl'].join('\\.');
    const modelFetchPattern = new RegExp(`fetch\\s*\\(\\s*${modelGlbExpression}`);
    for (const file of allFiles) {
      const r = rel(file);
      const code = readFileSync(file, 'utf8');
      if (code.includes(loaderName) || modelFetchPattern.test(code)) {
        violations.push(`${r}: unsafe GLB path`);
      }
      if (/from\s+['"]three(?:\/[^'"]*)?['"]/.test(code) && !r.startsWith('lib/providers/map/mapbox/')) {
        violations.push(`${r}: three import outside Mapbox provider`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('new Audio yalnızca audio adapter dosyasında', () => {
    const violations: string[] = [];
    for (const file of allFiles) {
      const r = rel(file);
      if (r.startsWith('lib/providers/audio/')) continue;
      if (/new\s+Audio\s*\(/.test(stripComments(readFileSync(file, 'utf8')))) {
        violations.push(r);
      }
    }
    expect(violations).toEqual([]);
  });

  it('Notification API yalnızca notification/platform adapter dosyalarında', () => {
    const violations: string[] = [];
    for (const file of allFiles) {
      const r = rel(file);
      if (
        r.startsWith('lib/providers/notification/') ||
        r.startsWith('lib/providers/platform/')
      ) {
        continue;
      }
      const code = stripComments(readFileSync(file, 'utf8'));
      if (/\bnew\s+Notification\s*\(|window\.Notification|'Notification' in window/.test(code)) {
        violations.push(r);
      }
    }
    expect(violations).toEqual([]);
  });

  it('serviceWorker.register yalnızca lib/pwa içinde', () => {
    const violations: string[] = [];
    for (const file of allFiles) {
      const r = rel(file);
      if (r.startsWith('lib/pwa/')) continue;
      if (/serviceWorker\s*\.\s*register/.test(stripComments(readFileSync(file, 'utf8')))) {
        violations.push(r);
      }
    }
    expect(violations).toEqual([]);
  });

  it('CSP ihlal eden dış kaynak referansı YOK (http:// dış URL, eval/Function)', () => {
    const violations: string[] = [];
    for (const file of allFiles) {
      const r = rel(file);
      const code = stripComments(readFileSync(file, 'utf8'));
      if (/['"]http:\/\/(?!localhost)/.test(code)) {
        violations.push(`${r} (http:// dış URL)`);
      }
      if (/\beval\s*\(|new\s+Function\s*\(/.test(code)) {
        violations.push(`${r} (eval/Function)`);
      }
    }
    expect(violations).toEqual([]);
  });
});
