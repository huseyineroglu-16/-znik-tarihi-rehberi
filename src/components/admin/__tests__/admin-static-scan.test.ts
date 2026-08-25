import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
/**
 * Admin UI statik güvenlik taraması (görev kabul kriteri 3; spec §5.4,
 * §9.5, §10.6; görev kısıtları).
 *
 *  - AuditLogViewer'DA silme/düzenleme KONTROLÜ YOKTUR (§5.4: "Audit log
 *    değiştirilemez veya admin UI'dan silinemez") — yalnızca GET okur
 *  - Admin yüzeyinde dangerouslySetInnerHTML / inline style / <script> YOK
 *    (nonce'lu strict CSP görev kısıtı)
 *  - localStorage/sessionStorage ERİŞİMİ YOK (secret client'a taşınmaz;
 *    oturum HttpOnly cookie'de)
 *
 * Yorumlar ayıklanır — yalnızca GERÇEK kod kullanımı ihlal sayılır
 * (desen, lib/pwa statik taramasıyla aynı yaklaşımdır).
 */

const ROOTS = [
  resolve(process.cwd(), 'src/app/admin'),
  resolve(process.cwd(), 'src/components/admin'),
] as const;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
    } else if (/\.tsx?$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"])\/\/[^\n]*/g, '$1');
}

// Test dosyaları taramaya DAHİL EDİLMEZ (kendi desenlerini içerirler).
const allFiles = ROOTS.flatMap((root) => walk(root)).filter(
  (file) => !file.includes('__tests__'),
);

function rel(file: string): string {
  return file.replace(resolve(process.cwd(), 'src') + '/', '');
}

function codeOf(file: string): string {
  return stripComments(readFileSync(file, 'utf8'));
}

describe('AuditLogViewer — salt-okunur zorunluluğu (spec §5.4)', () => {
  const viewer = allFiles.find((f) => f.endsWith('AuditLogViewer.tsx'));
  it('bileşen mevcut olmalı', () => {
    expect(viewer).toBeDefined();
  });

  it('HİÇBİR mutasyon isteği içermiyor (POST/PUT/PATCH/DELETE, upload)', () => {
    expect(viewer).toBeDefined();
    const code = codeOf(viewer as string);
    expect(code, 'adminApiUpload içermemeli').not.toContain('adminApiUpload');
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(code, `method '${method}' içermemeli`).not.toContain(`'${method}'`);
      expect(code, `method "${method}" içermemeli`).not.toContain(`"${method}"`);
    }
  });

  it('mutasyon kontrol bileşeni (ConfirmButton) KULLANMAZ', () => {
    expect(viewer).toBeDefined();
    const code = codeOf(viewer as string);
    expect(code).not.toContain('ConfirmButton');
  });

  it('yalnızca kanonik GET istemcisiyle okur (adminApiFetch, method belirtmeden)', () => {
    expect(viewer).toBeDefined();
    const code = codeOf(viewer as string);
    expect(code).toContain('adminApiFetch');
    expect(code).not.toMatch(/method\s*:/);
  });

  it('action filtresi KANONİK AUDIT_ACTIONS kaynağından gelir (yerel liste YOK)', () => {
    expect(viewer).toBeDefined();
    const code = codeOf(viewer as string);
    // Kanonik sabit import'u (audit-logging sahipliği) — ikinci action
    // listesi fork'u AGENTS.md §4 gereği YASAK.
    expect(code).toContain("from '@/lib/audit/events'");
    expect(code).toContain('AUDIT_ACTIONS.');
  });
});

describe('DashboardMetrics — kanonik sözleşme eşlemesi', () => {
  it("analytics/summary eşlemesi lib/admin-ui/analytics.ts'e delege edilir", () => {
    const metrics = allFiles.find((f) => f.endsWith('DashboardMetrics.tsx'));
    expect(metrics).toBeDefined();
    const code = codeOf(metrics as string);
    expect(code).toContain("from '@/lib/admin-ui/analytics'");
    expect(code).toContain('analyticsSummaryToCards');
  });
});

describe('admin yüzeyi — CSP ve secret kısıtları (görev kısıtları)', () => {
  it('dangerouslySetInnerHTML KULLANIMI YOK (§9.5/§10.6)', () => {
    const violations = allFiles.filter((f) => codeOf(f).includes('dangerouslySetInnerHTML'));
    expect(violations.map(rel)).toEqual([]);
  });

  it('inline style prop (style={{...}}) KULLANIMI YOK (nonce\'lu strict CSP)', () => {
    const violations = allFiles.filter((f) => /style\s*=\s*\{\{/.test(codeOf(f)));
    expect(violations.map(rel)).toEqual([]);
  });

  it('<script> etiketi YOK', () => {
    const violations = allFiles.filter((f) => /<script[\s>]/.test(codeOf(f)));
    expect(violations.map(rel)).toEqual([]);
  });

  it('localStorage/sessionStorage ERİŞİMİ YOK (oturum HttpOnly cookie\'de)', () => {
    const violations = allFiles.filter((f) =>
      /\blocalStorage\s*\.|\bsessionStorage\s*\./.test(codeOf(f)),
    );
    expect(violations.map(rel)).toEqual([]);
  });
});

describe('admin sayfaları — oturum kapısı taraması', () => {
  it('(protected) altındaki HER sayfa requireAdminPageSession çağırır (§9.2 UX guard)', () => {
    const protectedDir = resolve(process.cwd(), 'src/app/admin/(protected)');
    const pages = walk(protectedDir).filter((f) => f.endsWith('page.tsx'));
    expect(pages.length).toBeGreaterThan(0);
    const missing = pages
      .map((page) =>
        codeOf(page).includes('requireAdminPageSession') ? null : rel(page),
      )
      .filter((value): value is string => value !== null);
    expect(missing, `oturum kapısı olmayan sayfalar: ${missing.join(', ')}`).toEqual([]);
  });
});
