import type { AdminRole } from '@prisma/client';
import { requireAdminPageSession, getAuthorizedCities } from '@/lib/admin-ui/server-data';
import { ROLE_LABELS } from '@/lib/admin-ui/navigation';
import { DashboardMetrics } from '@/components/admin/DashboardMetrics';
import styles from '@/components/admin/admin.module.css';

/**
 * /admin — Dashboard (spec §5.4 "Dashboard").
 *
 * Güvenlik kuralları:
 *  - Metrikler yalnızca kullanıcının yetkili olduğu şehirler içindir
 *    (analitik API tarafında city-scoped; ekran yetkili şehirleri
 *    listeler). Analitik verileri anonimleştirilmiştir (§5.4).
 *  - Dashboard'da secret veya private URL GÖSTERİLMEZ — yalnızca şehir
 *    adları/slug'ları ve anonim özet sayılar.
 *
 * ⚠ Sayfa, layout ile PARALEL render edilebildiğinden (Next.js App
 * Router) veri okuyan her korunan sayfa KENDİ oturum doğrulamasını
 * kanonik validateSession ile yineler (requireAdminPageSession —
 * defense in depth; layout guard UX katmanıdır, asıl zorlama API'dedir,
 * spec §9.2).
 */
export default async function AdminDashboardPage() {
  const session = await requireAdminPageSession();
  const role: AdminRole = session.user.role;
  const cities = await getAuthorizedCities(session.adminUserId, role);

  return (
    <section aria-labelledby="dashboard-title">
      <h1 className={styles.pageTitle} id="dashboard-title">
        Dashboard
      </h1>
      <p className={styles.pageDesc}>
        Hoş geldiniz, {session.user.name} ({ROLE_LABELS[role] ?? role}).
      </p>

      <h2 className={styles.sectionTitle}>Yetkili Şehirler</h2>
      {cities.length === 0 ? (
        <p className={styles.muted}>Size atanmış şehir yok. Super Admin ile iletişime geçin.</p>
      ) : (
        <ul className={styles.cityChips}>
          {cities.map((city) => (
            <li key={city.id} className={styles.cityChip}>
              {city.name} ({city.slug})
            </li>
          ))}
        </ul>
      )}

      <h2 className={styles.sectionTitle}>Metrikler</h2>
      <DashboardMetrics />
    </section>
  );
}
