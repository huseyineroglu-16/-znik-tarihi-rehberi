import type { ReactNode } from 'react';
import { requireAdminPageSession } from '@/lib/admin-ui/server-data';
import { canMutateAnything } from '@/lib/admin-ui/permissions';
import { ROLE_LABELS } from '@/lib/admin-ui/navigation';
import { AdminNav } from '@/components/admin/AdminNav';
import { LogoutButton } from '@/components/admin/LogoutButton';
import styles from '@/components/admin/admin.module.css';

/**
 * Korunan admin sayfaları için server-side auth guard (spec §9.2).
 *
 * Oturum doğrulama kanonik yardımcıyla YENİDEN KULLANILIR
 * (requireAdminPageSession → validateSession; DB-backed, revoked/expire/
 * isActive dahil). Geçersiz oturum → /admin/login'e yönlendir.
 *
 * Rol bazlı görünürlük İKİ kanaldan gelir (ikisi de UX):
 *  - AdminNav: navigation.ts menü matrisi (§5.3) — hangi öğeler görünür
 *  - canMutateAnything (permissions.ts): salt-okunur roller (Viewer,
 *    Analyst — §5.1/§21.2) için oturum rozeti; bu rollerin ekranlarında
 *    mutasyon kontrolleri de aynı matrisle gizlenir.
 *
 * ⚠ GÜVENLİK NOTU (spec §5.2/§6.3, §9.2): Bu guard ve rol bazlı
 * görünürlük YALNIZCA UX katmanıdır — UI gizlemesi tek başına yetki
 * kontrolü OLAMAZ. Veri erişimi her API isteğinde sunucuda kanonik
 * requireRole (src/lib/auth/requireRole.ts) ile AYRICA ve BAĞLAYICI
 * olarak denetlenir. Middleware (src/middleware.ts) yalnızca ilk
 * katmandır. Admin sayfaları service worker cache'ine GİRMEZ (SW admin
 * içeriklerini cache'lemez — bu katman dokunmaz).
 */
export default async function ProtectedAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  // Paralel render edilen sayfalar kendi doğrulamasını yineler
  // (requireAdminPageSession); layout guard UX katmanıdır.
  const session = await requireAdminPageSession();
  const { user } = session;

  // Salt-okunur oturum rozeti — permissions.ts yetenek matrisinden
  // (UX; sunucu tarafı mutasyon reddi bağlayıcıdır).
  const readOnlySession = !canMutateAnything(user.role);

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <p className={styles.brand}>İznik 3D Rehber</p>
        <p className={styles.brandSub}>Yönetim Paneli</p>
        <AdminNav role={user.role} />
        <div className={styles.userBox}>
          <p className={styles.userName}>{user.name}</p>
          <p className={styles.userRole}>{ROLE_LABELS[user.role] ?? user.role}</p>
          {readOnlySession ? (
            <p className={styles.readOnlyBadge}>Salt okunur oturum</p>
          ) : null}
          <LogoutButton />
        </div>
      </aside>
      <div className={styles.content}>{children}</div>
    </div>
  );
}
