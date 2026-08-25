'use client';

import { useCallback, useEffect, useState } from 'react';
import { ADMIN_API, withPagination } from '@/lib/admin-ui/endpoints';
import { adminApiFetch } from '@/lib/admin-ui/api-client';
import {
  extractList,
  extractPagination,
  toAdminAuditLogRow,
  type AdminAuditLogRow,
} from '@/lib/admin-ui/types';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { StatusBadge } from './StatusBadge';
import styles from './admin.module.css';

/**
 * Audit Log görüntüleyici — READ-ONLY (spec §5.4).
 *
 * ⚠ DEĞİŞTİRİLEMEZLİK KURALI (§5.4): "Audit log değiştirilemez veya admin
 * UI'dan silinemez." Bu bileşen YALNIZCA GET /api/admin/audit-logs okur
 * (`{ logs, pagination }` zarfı); silme/düzenleme/export kontrolü İÇERMEZ
 * ve İÇERMEMELİDİR. Statik test (admin-static-scan.test.ts) bu bileşende
 * mutasyon çağrısı olmadığını doğrular. Log satırları düz metin olarak
 * render edilir (React escape — XSS yüzeyi yok); secret/token içeren
 * alanlar sunucu tarafında redakte edilir (audit/redact.ts).
 *
 * Filtreler backend whitelist'iyle hizalı (UX; sunucu doğrulaması
 * bağlayıcıdır): action → KANONİK AUDIT_ACTIONS sabitlerinden select
 * (src/lib/audit/events.ts — ikinci liste YARATILMAZ), result →
 * success|failure, entityType → `[a-z0-9_]+` desenine kısıtlı giriş.
 */

const PAGE_SIZE = 20;

/** Kanonik action değerleri → ekran etiketleri (AUDIT_ACTIONS birebir). */
const ACTION_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: AUDIT_ACTIONS.LOGIN, label: 'Giriş' },
  { value: AUDIT_ACTIONS.LOGOUT, label: 'Çıkış' },
  { value: AUDIT_ACTIONS.CREATE, label: 'Oluşturma' },
  { value: AUDIT_ACTIONS.UPDATE, label: 'Güncelleme' },
  { value: AUDIT_ACTIONS.DELETE, label: 'Silme' },
  { value: AUDIT_ACTIONS.PUBLISH, label: 'Yayına Alma' },
  { value: AUDIT_ACTIONS.UNPUBLISH, label: 'Yayından Çıkarma' },
  { value: AUDIT_ACTIONS.FILE_UPLOAD, label: 'Dosya Yükleme' },
  { value: AUDIT_ACTIONS.SPONSORSHIP_CHANGE, label: 'Sponsorluk Değişikliği' },
  { value: AUDIT_ACTIONS.ROLE_CHANGE, label: 'Rol Değişikliği' },
  { value: AUDIT_ACTIONS.SETTING_CHANGE, label: 'Ayar Değişikliği' },
  { value: AUDIT_ACTIONS.FAILED_LOGIN, label: 'Başarısız Giriş' },
  { value: AUDIT_ACTIONS.PASSWORD_RESET, label: 'Parola Sıfırlama' },
  { value: AUDIT_ACTIONS.FAILED_AUTHORIZATION, label: 'Yetki Reddi' },
  { value: AUDIT_ACTIONS.RATE_LIMIT_BLOCK, label: 'Rate Limit Bloğu' },
  { value: AUDIT_ACTIONS.SECURITY_SCAN_FAILURE, label: 'Güvenlik Tarama Hatası' },
];

const RESULT_OPTIONS = [
  { value: '', label: 'Tümü' },
  { value: 'success', label: 'Başarılı' },
  { value: 'failure', label: 'Başarısız' },
] as const;

/** EntityType giriş maskesi — backend deseni `/^[a-z0-9_]+$/` (UX). */
function sanitizeEntityTypeInput(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 50);
}

export function AuditLogViewer() {
  const [rows, setRows] = useState<AdminAuditLogRow[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [actionFilter, setActionFilter] = useState('');
  const [resultFilter, setResultFilter] = useState('');
  const [entityTypeFilter, setEntityTypeFilter] = useState('');

  const load = useCallback(async () => {
    setState('loading');
    setErrorMessage(null);
    const query = withPagination(
      {
        action: actionFilter,
        result: resultFilter,
        entityType: entityTypeFilter.trim(),
      },
      page,
      PAGE_SIZE,
    );
    const result = await adminApiFetch<unknown>(`${ADMIN_API.auditLogs}${query}`);
    if (result.ok) {
      setRows(
        extractList(result.data)
          .map(toAdminAuditLogRow)
          .filter((row): row is AdminAuditLogRow => row !== null),
      );
      setTotalPages(extractPagination(result.data)?.totalPages ?? null);
      setState('ready');
    } else {
      // Güvenli zarf mesajı (safeError sözleşmesi) — iç detay sızdırılmaz.
      setRows([]);
      setTotalPages(null);
      setErrorMessage(result.error.message);
      setState('error');
    }
  }, [actionFilter, resultFilter, entityTypeFilter, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const nextPageDisabled = totalPages !== null ? page >= totalPages : rows.length < PAGE_SIZE;

  return (
    <section aria-labelledby="audit-title">
      <h1 className={styles.pageTitle} id="audit-title">
        Audit Log
      </h1>
      <p className={styles.pageDesc}>
        Salt-okunur denetim kayıtları (spec §5.4). Kayıtlar değiştirilemez ve bu arayüzden
        silinemez.
      </p>

      {state === 'error' ? (
        <div className={`${styles.notice} ${styles.noticeWarn}`} role="alert">
          {errorMessage ?? 'Kayıtlar yüklenemedi.'}
        </div>
      ) : null}

      <div className={styles.filterBar}>
        <div className={styles.fieldRow}>
          <label htmlFor="audit-action">Eylem</label>
          <select
            id="audit-action"
            value={actionFilter}
            onChange={(e) => {
              setPage(1);
              setActionFilter(e.target.value);
            }}
          >
            <option value="">Tümü</option>
            {ACTION_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.fieldRow}>
          <label htmlFor="audit-result">Sonuç</label>
          <select
            id="audit-result"
            value={resultFilter}
            onChange={(e) => {
              setPage(1);
              setResultFilter(e.target.value);
            }}
          >
            {RESULT_OPTIONS.map((option) => (
              <option key={option.value || 'all'} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.fieldRow}>
          <label htmlFor="audit-entity">Varlık türü</label>
          <input
            id="audit-entity"
            value={entityTypeFilter}
            onChange={(e) => {
              setPage(1);
              setEntityTypeFilter(sanitizeEntityTypeInput(e.target.value));
            }}
            placeholder="ör. site (a-z, 0-9, _)"
            inputMode="text"
            autoComplete="off"
          />
        </div>
        <button type="button" className={styles.btn} onClick={() => void load()}>
          Filtrele
        </button>
      </div>

      <table className={styles.table}>
        <thead>
          <tr>
            <th>Zaman</th>
            <th>Eylem</th>
            <th>Varlık</th>
            <th>Entity ID</th>
            <th>Aktör</th>
            <th>Şehir</th>
            <th>Sonuç</th>
          </tr>
        </thead>
        <tbody>
          {state === 'loading' ? (
            <tr>
              <td colSpan={7} className={styles.muted}>
                Yükleniyor…
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={7} className={styles.muted}>
                Kayıt yok.
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.id}>
                <td>{row.createdAt ? new Date(row.createdAt).toLocaleString('tr-TR') : '—'}</td>
                <td>{row.action}</td>
                <td>{row.entityType || '—'}</td>
                <td>{row.entityId ? row.entityId.slice(0, 8) : '—'}</td>
                <td>{row.actorId ? row.actorId.slice(0, 8) : '—'}</td>
                <td>{row.cityId ? row.cityId.slice(0, 8) : '—'}</td>
                <td>
                  <StatusBadge value={row.result} />
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      <div className={styles.pager}>
        <button
          type="button"
          className={styles.btn}
          onClick={() => setPage((current) => Math.max(1, current - 1))}
          disabled={page <= 1}
        >
          Önceki
        </button>
        <span>
          Sayfa {page}
          {totalPages !== null && totalPages > 0 ? ` / ${totalPages}` : ''}
        </span>
        <button
          type="button"
          className={styles.btn}
          onClick={() => setPage((current) => current + 1)}
          disabled={nextPageDisabled}
        >
          Sonraki
        </button>
      </div>
    </section>
  );
}
