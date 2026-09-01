import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_NAV_ITEMS,
  canAccessNavItem,
  findNavItem,
  navItemsForRole,
} from '../navigation';

/**
 * Admin navigasyon testleri (spec §5.3; görev kabul kriteri 1 ve 3).
 *
 *  - Menü, §5.3'teki 18 öğeyi AYNI sırayla içerir.
 *  - Rol bazlı görünürlük: Sponsor Manager 'Eserler'i GÖRMEZ (§5.1/§21.2),
 *    Analyst yalnızca Dashboard+Analitik, Viewer yönetim ekranlarını görmez.
 *  - Menüde görünen HER öğe gerçek bir sayfaya çözümlenir (404 link YOK).
 *
 * ⚠ Bu testler UX görünürlüğünü doğrular; yetkilendirmenin bağlayıcı
 * katmanı sunucudaki kanonik requireRole'dür (spec §5.2/§6.3).
 */

/** spec §5.3 sırasıyla beklenen (label, href) çiftleri. */
const SPEC_53_ITEMS: ReadonlyArray<readonly [string, string]> = [
  ['Dashboard', '/admin'],
  ['Şehirler', '/admin/cities'],
  ['Eserler', '/admin/sites'],
  ['Kategoriler', '/admin/categories'],
  ['3D Modeller', '/admin/models'],
  ['Ses Kayıtları', '/admin/audios'],
  ['Rotalar', '/admin/routes'],
  ['Fotoğraf Noktaları', '/admin/photo-points'],
  ['Mekanlar & Sponsorluklar', '/admin/places'],
  ['Etkinlikler', '/admin/events'],
  ['Restorasyon', '/admin/restoration'],
  ['QR Kodlar', '/admin/qr'],
  ['Offline Paketler', '/admin/offline-packages'],
  ['Analitik', '/admin/analytics'],
  ['Kullanıcılar & Roller', '/admin/users'],
  ['Audit Log', '/admin/audit-logs'],
  ['Ayarlar', '/admin/settings'],
  ['Güvenlik Ayarları', '/admin/security'],
];

function hrefsFor(role: string): string[] {
  return navItemsForRole(role as Parameters<typeof navItemsForRole>[0]).map(
    (item) => item.href,
  );
}

describe('admin navigasyon — §5.3 birebir eşleşme', () => {
  it('menü §5.3 öğelerini AYNI sırayla ve eksiksiz içerir', () => {
    expect(ADMIN_NAV_ITEMS.map((item) => [item.label, item.href])).toEqual(
      SPEC_53_ITEMS.map(([label, href]) => [label, href]),
    );
  });

  it('menüdeki HER öğe gerçek bir sayfaya çözümlenir (aktif link, 404 yok)', () => {
    const protectedDir = resolve(process.cwd(), 'src/app/admin/(protected)');
    const missing = ADMIN_NAV_ITEMS.map(({ href }) => {
      // '/admin/cities' → '<protectedDir>/cities/page.tsx' (join segmenti
      // göreli işler; resolve mutlak yola kaçırırdı).
      const subPath = href === '/admin' ? '' : href.slice('/admin'.length);
      const pagePath = join(protectedDir, subPath, 'page.tsx');
      return existsSync(pagePath) ? null : `${href} → ${pagePath}`;
    }).filter((value): value is string => value !== null);
    expect(missing, `sayfasız menü öğeleri: ${missing.join(', ')}`).toEqual([]);
  });
});

describe('admin navigasyon — rol bazlı menü görünürlüğü (UX)', () => {
  it('SUPER_ADMIN tüm 18 öğeyi görür', () => {
    expect(hrefsFor('SUPER_ADMIN')).toHaveLength(SPEC_53_ITEMS.length);
  });

  it('SPONSOR_MANAGER "Eserler"i GÖRMEZ; yalnızca Dashboard + Mekanlar görür (§5.1/§21.2)', () => {
    const hrefs = hrefsFor('SPONSOR_MANAGER');
    expect(hrefs).toEqual(['/admin', '/admin/places']);
    expect(hrefs).not.toContain('/admin/sites');
    expect(hrefs).not.toContain('/admin/models');
    expect(hrefs).not.toContain('/admin/audios');
    expect(hrefs).not.toContain('/admin/routes');
    expect(hrefs).not.toContain('/admin/users');
    expect(hrefs).not.toContain('/admin/audit-logs');
  });

  it('ANALYST yalnızca Dashboard + Analitik görür (read-only analitik, §5.1)', () => {
    expect(hrefsFor('ANALYST')).toEqual(['/admin', '/admin/analytics']);
  });

  it('VIEWER içerik listelerini görür fakat yönetim ekranlarını GÖRMEZ', () => {
    const hrefs = hrefsFor('VIEWER');
    for (const visible of ['/admin', '/admin/sites', '/admin/models', '/admin/audios', '/admin/places']) {
      expect(hrefs).toContain(visible);
    }
    for (const hidden of [
      '/admin/cities',
      '/admin/qr',
      '/admin/offline-packages',
      '/admin/analytics',
      '/admin/users',
      '/admin/audit-logs',
      '/admin/settings',
      '/admin/security',
    ]) {
      expect(hrefs).not.toContain(hidden);
    }
  });

  it('EDITOR eser/rota/etkinlik yüzeylerini görür; model/ses/kullanıcı görmez', () => {
    const hrefs = hrefsFor('EDITOR');
    expect(hrefs).toContain('/admin/sites');
    expect(hrefs).toContain('/admin/routes');
    expect(hrefs).toContain('/admin/events');
    expect(hrefs).not.toContain('/admin/models');
    expect(hrefs).not.toContain('/admin/audios');
    expect(hrefs).not.toContain('/admin/users');
  });

  it('TRANSLATOR eser/rota metin yüzeylerini görür; mekan/sponsorluk görmez', () => {
    const hrefs = hrefsFor('TRANSLATOR');
    expect(hrefs).toContain('/admin/sites');
    expect(hrefs).toContain('/admin/routes');
    expect(hrefs).not.toContain('/admin/places');
  });

  it('navItemsForRole §5.3 sırasını korur', () => {
    const order = SPEC_53_ITEMS.map(([, href]) => href);
    const superOrder = hrefsFor('SUPER_ADMIN');
    expect(superOrder).toEqual(order);
  });
});

describe('canAccessNavItem — sayfa rol kapısı (UX)', () => {
  it('izin verilen rol true, izin verilmeyen rol false döner', () => {
    expect(canAccessNavItem('SPONSOR_MANAGER', '/admin/places')).toBe(true);
    expect(canAccessNavItem('SPONSOR_MANAGER', '/admin/sites')).toBe(false);
    expect(canAccessNavItem('VIEWER', '/admin/users')).toBe(false);
    expect(canAccessNavItem('SUPER_ADMIN', '/admin/security')).toBe(true);
  });

  it('bilinmeyen href default-deny → false (SUPER_ADMIN dahil)', () => {
    expect(canAccessNavItem('SUPER_ADMIN', '/admin/does-not-exist')).toBe(false);
  });

  it('findNavItem bilinen href döndürür, bilinmeyende null', () => {
    expect(findNavItem('/admin/sites')?.label).toBe('Eserler');
    expect(findNavItem('/admin/unknown')).toBeNull();
  });
});
