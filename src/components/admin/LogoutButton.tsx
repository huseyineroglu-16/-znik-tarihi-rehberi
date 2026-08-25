'use client';

import { useState } from 'react';
import { ADMIN_API } from '@/lib/admin-ui/endpoints';
import { adminApiFetch } from '@/lib/admin-ui/api-client';
import styles from './admin.module.css';

/**
 * Logout butonu — POST /api/admin/auth/logout + CSRF (spec §6.2/§6.4).
 *
 * Logout bir MUTASYONDUR: api-client x-csrf-token header'ını otomatik
 * ekler (double-submit). Sunucu oturumu DB'de iptal eder (server-side
 * invalidation) ve cookie'yi temizler. Sonuç ne olursa olsun login'e
 * yönlendirilir — oturum çoktan ölmüş olabilir; güvenli yön kapanıştır.
 */
export function LogoutButton() {
  const [busy, setBusy] = useState(false);

  async function handleLogout() {
    setBusy(true);
    try {
      await adminApiFetch(ADMIN_API.logout, { method: 'POST' });
    } finally {
      if (typeof window !== 'undefined') {
        window.location.assign('/admin/login');
      }
    }
  }

  return (
    <button
      type="button"
      className={styles.btn}
      onClick={handleLogout}
      disabled={busy}
    >
      {busy ? 'Çıkış yapılıyor…' : 'Çıkış Yap'}
    </button>
  );
}
