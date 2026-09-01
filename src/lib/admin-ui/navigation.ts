import type { AdminRole } from '@prisma/client';

/**
 * Admin navigasyon — spec §5.3 menü yapısının TEK tanımı (admin-frontend).
 *
 * ⚠ GÜVENLİK NOTU (spec §5.2/§6.3, §21.2): Buradaki rol görünürlüğü
 * YALNIZCA UX'tir — menüde görünmemek erişim kontrolü DEĞİLDİR. Asıl
 * yetki kontrolü her API isteğinde sunucuda kanonik requireRole
 * (src/lib/auth/requireRole.ts) ile yapılır. UI gizleme tek katman
 * OLAMAZ; bu matris §5.1 rol tanımlarının ekran yansımasıdır.
 *
 * Rol → menü eşlemesi (§5.1):
 *  - Super Admin: tüm modüller + şehir/kullanıcı/ayar yönetimi
 *  - Content Admin: eser, rota, model, ses, foto noktası, mekan
 *  - Editor: içerik oluşturma/düzenleme (publish YOK — §5.2)
 *  - Translator: yalnızca çeviri alanları (eser/rota metinleri)
 *  - Sponsor Manager: yalnızca mekan & sponsorluk (tarihi eser YOK)
 *  - Analyst: yalnızca read-only analitik
 *  - Viewer: yalnızca görüntüleme (hiçbir mutasyon butonu yok)
 */

export interface AdminNavItem {
  href: string;
  label: string;
  /** Menü öğesini görebilen roller (UX görünürlüğü — yetki DEĞİL). */
  roles: readonly AdminRole[];
}

const ALL_ROLES: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'EDITOR',
  'TRANSLATOR',
  'SPONSOR_MANAGER',
  'ANALYST',
  'VIEWER',
];

/** İçerik liste ekranlarını görebilen roller (mutasyon yetkisi ayrıca permissions.ts). */
const CONTENT_VIEWERS: readonly AdminRole[] = [
  'SUPER_ADMIN',
  'CONTENT_ADMIN',
  'EDITOR',
  'TRANSLATOR',
  'VIEWER',
];

/** spec §5.3 sırasıyla menü (Dashboard → Güvenlik Ayarları). */
export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  { href: '/admin', label: 'Dashboard', roles: ALL_ROLES },
  {
    href: '/admin/cities',
    label: 'Şehirler',
    // §5.1: şehir yönetimi Super Admin
    roles: ['SUPER_ADMIN'],
  },
  {
    href: '/admin/sites',
    label: 'Eserler',
    // §5.1: Sponsor Manager tarihi içeriklere ERİŞEMEZ (§21.2 test);
    // Analyst yalnızca analitik yüzeyini görür.
    roles: CONTENT_VIEWERS,
  },
  {
    href: '/admin/categories',
    label: 'Kategoriler',
    roles: CONTENT_VIEWERS,
  },
  {
    href: '/admin/models',
    label: '3D Modeller',
    // §8.4 upload sözleşmesi: CONTENT_ADMIN|SUPER_ADMIN; Viewer read-only
    roles: ['SUPER_ADMIN', 'CONTENT_ADMIN', 'VIEWER'],
  },
  {
    href: '/admin/audios',
    label: 'Ses Kayıtları',
    roles: ['SUPER_ADMIN', 'CONTENT_ADMIN', 'VIEWER'],
  },
  {
    href: '/admin/routes',
    label: 'Rotalar',
    roles: CONTENT_VIEWERS,
  },
  {
    href: '/admin/photo-points',
    label: 'Fotoğraf Noktaları',
    roles: ['SUPER_ADMIN', 'CONTENT_ADMIN', 'EDITOR', 'VIEWER'],
  },
  {
    href: '/admin/places',
    label: 'Mekanlar & Sponsorluklar',
    // §5.1: Sponsor Manager'ın TEK içerik yüzeyi
    roles: ['SUPER_ADMIN', 'CONTENT_ADMIN', 'SPONSOR_MANAGER', 'VIEWER'],
  },
  {
    href: '/admin/events',
    label: 'Etkinlikler',
    roles: ['SUPER_ADMIN', 'CONTENT_ADMIN', 'EDITOR', 'VIEWER'],
  },
  {
    href: '/admin/restoration',
    label: 'Restorasyon',
    roles: ['SUPER_ADMIN', 'CONTENT_ADMIN', 'EDITOR', 'VIEWER'],
  },
  {
    href: '/admin/qr',
    label: 'QR Kodlar',
    roles: ['SUPER_ADMIN', 'CONTENT_ADMIN'],
  },
  {
    href: '/admin/offline-packages',
    label: 'Offline Paketler',
    roles: ['SUPER_ADMIN', 'CONTENT_ADMIN'],
  },
  {
    href: '/admin/analytics',
    label: 'Analitik',
    // §5.1: Analyst read-only analytics
    roles: ['SUPER_ADMIN', 'ANALYST'],
  },
  {
    href: '/admin/users',
    label: 'Kullanıcılar & Roller',
    // §5.2: rol değişikliği yalnızca Super Admin
    roles: ['SUPER_ADMIN'],
  },
  {
    href: '/admin/audit-logs',
    label: 'Audit Log',
    // §8.4 "privileged role" — default-deny: v1'de yalnızca Super Admin
    // (backend endpoint'i sözleşmeye bağlanınca genişletilebilir).
    roles: ['SUPER_ADMIN'],
  },
  {
    href: '/admin/settings',
    label: 'Ayarlar',
    // §5.1: sistem ayarları Super Admin
    roles: ['SUPER_ADMIN'],
  },
  {
    href: '/admin/security',
    label: 'Güvenlik Ayarları',
    roles: ['SUPER_ADMIN'],
  },
];

/** Rolün görebildiği menü öğeleri (§5.3 sırası korunur). */
export function navItemsForRole(role: AdminRole): readonly AdminNavItem[] {
  return ADMIN_NAV_ITEMS.filter((item) => item.roles.includes(role));
}

/** href'e karşılık gelen menü öğesi (yoksa null). */
export function findNavItem(href: string): AdminNavItem | null {
  return ADMIN_NAV_ITEMS.find((item) => item.href === href) ?? null;
}

/**
 * Rol bu menü öğesinin EKRANINA erişebilir mi (UX kapısı).
 *
 * Placeholder ve gerçek sayfaların ortak rol kontrolü — menü matrisinin
 * TEK tanımını (ADMIN_NAV_ITEMS) yeniden kullanur, ikinci bir rol listesi
 * YARATMAZ. Bilinmeyen href → false (default-deny UX).
 *
 * ⚠ GÜVENLİK NOTU: Bu kontrol yalnızca sayfa görünürlüğü UX'idir; asıl
 * bağlayıcı yetki her API isteğinde sunucuda kanonik requireRole ile
 * denetlenir (spec §5.2/§6.3). Veri işlemeyen placeholder ekranlarda
 * erişim reddi yalnızca bilgi amaçlıdır.
 */
export function canAccessNavItem(role: AdminRole, href: string): boolean {
  const item = findNavItem(href);
  return item !== null && item.roles.includes(role);
}

/** Rol etiketleri (ekran gösterimi). */
export const ROLE_LABELS: Record<AdminRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  CONTENT_ADMIN: 'İçerik Yöneticisi',
  EDITOR: 'Editör',
  TRANSLATOR: 'Çevirmen',
  SPONSOR_MANAGER: 'Sponsor Yöneticisi',
  ANALYST: 'Analist',
  VIEWER: 'Görüntüleyici',
};
