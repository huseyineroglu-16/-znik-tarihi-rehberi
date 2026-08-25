import type { AdminRole } from '@prisma/client';
import { ROLE_LABELS } from '@/lib/admin-ui/navigation';
import styles from './admin.module.css';

/**
 * Erişim reddi paneli — UI seviyesi rol kontrolü (UX).
 *
 * ⚠ GÜVENLİK NOTU: Bu panel YALNIZCA kullanıcı deneyimini iyileştirir;
 * koruma SUNUCUDADIR (kanonik requireRole — spec §5.2/§6.3). Rol
 * gizlemesi tek başına yetkilendirme KATMANI DEĞİLDİR: burada reddedilen
 * bir kullanıcı API'ye doğrudan istek gönderse yine 403 alır.
 */
export function AccessDeniedPanel({ role }: { role: AdminRole }) {
  return (
    <section aria-labelledby="access-denied-title">
      <h1 className={styles.pageTitle} id="access-denied-title">
        Erişim engellendi
      </h1>
      <p className={styles.pageDesc}>
        Bu ekran için yetkiniz yok. Rolünüz:{' '}
        <strong>{ROLE_LABELS[role] ?? role}</strong>. Yetki talebi için Super Admin ile
        iletişime geçin.
      </p>
      <div className={`${styles.notice} ${styles.noticeWarn}`}>
        Bu sayfaya erişim denemeleri sunucu tarafında denetlenir ve kayda geçer.
      </div>
    </section>
  );
}
