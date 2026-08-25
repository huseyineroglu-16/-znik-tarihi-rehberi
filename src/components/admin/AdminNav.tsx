import Link from 'next/link';
import type { AdminRole } from '@prisma/client';
import { navItemsForRole } from '@/lib/admin-ui/navigation';
import styles from './admin.module.css';

/**
 * Rol-farkındalıklı admin navigasyonu (spec §5.3) — saf server component.
 *
 * ⚠ GÜVENLİK NOTU: Menü görünürlüğü UX'tir; asıl erişim kontrolü her
 * API isteğinde sunucuda kanonik requireRole ile yapılır (spec §5.2/§6.3).
 * Bu bileşen session'dan gelen rolü (server'da validateSession ile
 * doğrulanmış) kullanır — client'a rol yetki KARARI olarak değil,
 * görüntüleme tercihleri için iletilir.
 */
export function AdminNav({ role }: { role: AdminRole }) {
  const items = navItemsForRole(role);
  return (
    <nav aria-label="Admin ana menü">
      <ul className={styles.nav}>
        {items.map((item) => (
          <li key={item.href}>
            <Link href={item.href}>{item.label}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
