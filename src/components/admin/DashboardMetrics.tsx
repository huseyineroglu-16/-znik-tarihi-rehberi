'use client';

import { useEffect, useState } from 'react';
import { ADMIN_API } from '@/lib/admin-ui/endpoints';
import { adminApiFetch } from '@/lib/admin-ui/api-client';
import { analyticsSummaryToCards, type AnalyticsCard } from '@/lib/admin-ui/analytics';
import styles from './admin.module.css';

/**
 * Dashboard metrik kartları — GET /api/admin/analytics/summary (§8.4).
 *
 * Sözleşme OTURDU: yanıt `{ totals, byEventName, ... }` şeklindedir;
 * eşleme kanonik analytics.ts'te (analyticsSummaryToCards). Analitik
 * verileri anonimleştirilmiştir (§5.4/§16.4) — burada YALNIZCA özet
 * sayılar gösterilir, PII/secret/private URL ASLA render edilmez.
 *
 * Rol notu: özet ucu ANALYTICS_READ_ROLES (SUPER_ADMIN/CONTENT_ADMIN/
 * ANALYST) içindir; diğer roller 403 alır ve "bu rol için yok" bilgisini
 * görür — bu bir UX durumudur, yetki kararı SUNUCUDA verilir (§5.2).
 */

interface MetricsState {
  status: 'loading' | 'ready' | 'forbidden' | 'unavailable';
  cards: AnalyticsCard[];
}

export function DashboardMetrics() {
  const [state, setState] = useState<MetricsState>({ status: 'loading', cards: [] });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const result = await adminApiFetch<unknown>(ADMIN_API.analyticsSummary);
      if (cancelled) return;
      if (result.ok) {
        const cards = analyticsSummaryToCards(result.data);
        setState(
          cards.length > 0
            ? { status: 'ready', cards }
            : { status: 'unavailable', cards: [] },
        );
      } else if (result.error.status === 403) {
        // Rol için analitik özeti yok (ANALYTICS_READ_ROLES dışı) — UX.
        setState({ status: 'forbidden', cards: [] });
      } else {
        // 404/409/5xx/ağ → güvenli degrade durumu.
        setState({ status: 'unavailable', cards: [] });
      }
    })().catch(() => {
      if (!cancelled) setState({ status: 'unavailable', cards: [] });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === 'loading') {
    return (
      <div className={styles.cardGrid} aria-busy="true">
        <div className={styles.card}>
          <p className={styles.cardLabel}>Analitik</p>
          <p className={styles.cardValue}>…</p>
          <p className={styles.cardHint}>Özet yükleniyor</p>
        </div>
      </div>
    );
  }

  if (state.status === 'forbidden') {
    return (
      <div className={styles.cardGrid}>
        <div className={styles.card}>
          <p className={styles.cardLabel}>Analitik</p>
          <p className={styles.cardValue}>—</p>
          <p className={styles.cardHint}>Bu rol için analitik özeti mevcut değil</p>
        </div>
      </div>
    );
  }

  if (state.status === 'unavailable') {
    return (
      <div className={styles.cardGrid}>
        <div className={styles.card}>
          <p className={styles.cardLabel}>Analitik</p>
          <p className={styles.cardValue}>—</p>
          <p className={styles.cardHint}>Analitik özeti şu anda alınamadı</p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.cardGrid}>
      {state.cards.map((card) => (
        <div className={styles.card} key={card.key}>
          <p className={styles.cardLabel}>{card.label}</p>
          <p className={styles.cardValue}>{card.value}</p>
          <p className={styles.cardHint}>Anonimleştirilmiş özet</p>
        </div>
      ))}
    </div>
  );
}
