import { ROLE_LABELS } from '@/lib/admin-ui/navigation';
import styles from './admin.module.css';

/**
 * Kullanıcılar & Roller — UI İSKELETİ (spec §5.1/§5.2).
 *
 * Kullanıcı listesi ve rol değiştirme API'si BACKLOG'dadır (§8.4'te
 * yok). Bu yüzden:
 *  - Liste verisi ÇEKİLMEZ (uydurma veri YOK); "API bekleniyor" durumu.
 *  - Rol değiştirme butonları DISABLED'dır — tıklanabilir mutasyon
 *    yüzeyi oluşturmaz.
 * Ekran yalnızca SUPER_ADMIN'a gösterilir (navigation.ts + sayfa
 * kontrolü); asıl zorlama sunucuda olacaktır (§5.2: "Role değişikliği
 * yalnızca Super Admin tarafından yapılır ve audit log'a yazılır").
 */

const ROLE_OPTIONS = Object.keys(ROLE_LABELS);

export function UsersPanel() {
  return (
    <section aria-labelledby="users-title">
      <h1 className={styles.pageTitle} id="users-title">
        Kullanıcılar &amp; Roller
      </h1>
      <p className={styles.pageDesc}>
        Kullanıcı yönetimi (spec §5.2). Rol değişikliği yalnızca Super Admin tarafından yapılır
        ve audit log&apos;a yazılır.
      </p>

      <div className={`${styles.notice} ${styles.noticeInfo}`}>
        Kullanıcı listesi ve rol değiştirme API&apos;si henüz tanımlı değil — API bekleniyor.
        Aşağıdaki kontroller etkinleştirilmeden önce sunucu tarafı sözleşmenin (auth + audit +
        MFA zorunluluğu) bağlanması gerekir.
      </div>

      <table className={styles.table}>
        <thead>
          <tr>
            <th>Kullanıcı</th>
            <th>Rol</th>
            <th>MFA</th>
            <th>Durum</th>
            <th>Rol Değiştir</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td colSpan={5} className={styles.muted}>
              API bekleniyor — kayıt listesi yüklenemiyor.
            </td>
          </tr>
        </tbody>
      </table>

      <div className={styles.form}>
        <h2 className={styles.formTitle}>Rol Değiştirme (iskelet)</h2>
        <div className={styles.fieldGrid}>
          <div className={styles.fieldRow}>
            <label htmlFor="users-role-select">Yeni rol</label>
            <select id="users-role-select" disabled defaultValue="">
              <option value="">API bekleniyor…</option>
              {ROLE_OPTIONS.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role as keyof typeof ROLE_LABELS]}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.fieldRow}>
            <label>&nbsp;</label>
            <button type="button" className={styles.btn} disabled>
              Rolü Güncelle (API bekleniyor)
            </button>
          </div>
        </div>
        <p className={styles.hint}>
          Etkinleştirildiğinde: rol değişikliği step-up auth + audit log ile yapılacak (§5.2).
        </p>
      </div>
    </section>
  );
}
