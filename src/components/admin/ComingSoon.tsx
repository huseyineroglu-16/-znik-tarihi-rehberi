import styles from './admin.module.css';

/**
 * "Yakında" placeholder ekranı — Faz 8B kapsamı dışındaki modüller
 * (Etkinlikler, Restorasyon, QR, Offline Paketler, Analitik, Ayarlar,
 * Güvenlik, Şehirler, Rotalar, Fotoğraf Noktaları).
 *
 * Hiçbir veri işleme içermez; API bağımlılığı YOKTUR.
 */
export function ComingSoon({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <section aria-labelledby="coming-soon-title">
      <h1 className={styles.pageTitle} id="coming-soon-title">
        {title}
      </h1>
      <p className={styles.pageDesc}>{description}</p>
      <div className={`${styles.notice} ${styles.noticeInfo}`}>
        Bu modül yakında eklenecek. Şu anda görüntülenecek veya düzenlenecek veri yok.
      </div>
    </section>
  );
}
