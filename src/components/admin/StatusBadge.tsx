import styles from './admin.module.css';

/**
 * Durum rozeti — moderation/scan/publish göstergeleri (saf bileşen).
 * Değerler sunucudan gelen whitelist enum'larıdır; bilinmeyen değer
 * güvenli "muted" rozete düşer (fail-safe görüntüleme).
 */

type BadgeTone = 'ok' | 'warn' | 'err' | 'muted';

function toneFor(value: string): BadgeTone {
  switch (value) {
    case 'PUBLISHED':
    case 'CLEAN':
    case 'APPROVED':
    case 'ACTIVE':
    case 'success':
      return 'ok';
    case 'PENDING':
    case 'SCANNING':
    case 'QUARANTINED':
      return 'warn';
    case 'INFECTED':
    case 'ERROR':
    case 'REJECTED':
    case 'failure':
      return 'err';
    default:
      return 'muted';
  }
}

// CSS module indeksleme noUncheckedIndexedAccess altında string|undefined
// döner; sınıf yoksa boş string güvenli geri düşüştür (fail-safe).
const TONE_CLASS: Record<BadgeTone, string> = {
  ok: styles.badgeOk ?? '',
  warn: styles.badgeWarn ?? '',
  err: styles.badgeErr ?? '',
  muted: styles.badgeMuted ?? '',
};

export function StatusBadge({ value }: { value: string }) {
  const tone = toneFor(value);
  return <span className={`${styles.badge} ${TONE_CLASS[tone]}`}>{value}</span>;
}

/** Yayın durumu rozeti (published boolean → etiket). */
export function PublishedBadge({ published }: { published: boolean }) {
  return (
    <span className={`${styles.badge} ${published ? styles.badgeOk : styles.badgeMuted}`}>
      {published ? 'Yayında' : 'Yayın dışı'}
    </span>
  );
}
