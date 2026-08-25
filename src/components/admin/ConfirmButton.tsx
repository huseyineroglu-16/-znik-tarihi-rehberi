'use client';

import { useState, type ReactNode } from 'react';
import type { AdminApiResult } from '@/lib/admin-ui/api-client';
import styles from './admin.module.css';

/**
 * Onay diyaloğlu mutasyon butonu — güvenlik UX'i (görev kapsamı 10).
 *
 * Mutasyonlarda (publish/unpublish/approve/reject vb.) window.confirm ile
 * ikinci bir onay adımı gösterilir. Bu YALNIZCA UX'tir; asıl CSRF + RBAC
 * kontrolü sunucudadır (requireRole). onDone ile liste yenilenebilir.
 */
export function ConfirmButton({
  label,
  confirmMessage,
  action,
  onDone,
  disabled = false,
  danger = false,
}: {
  label: string;
  confirmMessage: string;
  action: () => Promise<AdminApiResult<unknown>>;
  onDone?: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAction() {
    if (typeof window !== 'undefined' && !window.confirm(confirmMessage)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      onDone?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className={styles.actions}>
      <button
        type="button"
        className={`${styles.btn} ${danger ? styles.btnDanger : ''}`}
        onClick={handleAction}
        disabled={busy || disabled}
      >
        {busy ? '…' : label}
      </button>
      {error ? <span className={styles.errorText} role="alert">{error}</span> : null}
    </span>
  );
}

/** Satır içi hata mesajı (generic — iç detay sızdırmaz, spec §8.2). */
export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p className={styles.errorText} role="alert">
      {children}
    </p>
  );
}

/** Satır içi başarı mesajı. */
export function FormSuccess({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p className={styles.successText}>{children}</p>;
}
