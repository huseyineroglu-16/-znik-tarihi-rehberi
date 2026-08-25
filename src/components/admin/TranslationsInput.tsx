'use client';

import { useState } from 'react';
import styles from './admin.module.css';

/**
 * tr/en sekmeli translation alanı (spec §7.2 — Json translation alanları).
 *
 * Değerler DÜZ METİN olarak toplanır; client'ta sanitize YAPILMAZ —
 * sunucudaki kanonik doğrulama/sanitizasyon (isValidTranslations +
 * alan-özel temizlik, i18n-content-security) bağlayıcıdır. Rich text
 * editörü YOK (v1 kısıtı). React render escape eder (XSS yüzeyi yok).
 */

export interface TranslationsValue {
  tr: string;
  en: string;
}

export const EMPTY_TRANSLATIONS: TranslationsValue = { tr: '', en: '' };

export function TranslationsInput({
  idPrefix,
  label,
  value,
  onChange,
  required = false,
  disabled = false,
  rows = 2,
  hint,
}: {
  idPrefix: string;
  label: string;
  value: TranslationsValue;
  onChange: (next: TranslationsValue) => void;
  required?: boolean;
  disabled?: boolean;
  rows?: number;
  hint?: string;
}) {
  const [activeLang, setActiveLang] = useState<'tr' | 'en'>('tr');

  return (
    <div className={styles.fieldRow}>
      <span id={`${idPrefix}-label`}>
        {label} {required ? '*' : ''}
        <span className={styles.tabs} role="tablist" aria-label={`${label} dili`}>
          {(['tr', 'en'] as const).map((lang) => (
            <button
              key={lang}
              type="button"
              role="tab"
              aria-selected={activeLang === lang}
              className={`${styles.tab} ${activeLang === lang ? styles.tabActive : ''}`}
              onClick={() => setActiveLang(lang)}
              disabled={disabled}
            >
              {lang.toUpperCase()}
            </button>
          ))}
        </span>
      </span>
      <textarea
        id={`${idPrefix}-${activeLang}`}
        aria-labelledby={`${idPrefix}-label`}
        rows={rows}
        value={value[activeLang]}
        onChange={(event) => onChange({ ...value, [activeLang]: event.target.value })}
        disabled={disabled}
      />
      {hint ? <p className={styles.hint}>{hint}</p> : null}
    </div>
  );
}
