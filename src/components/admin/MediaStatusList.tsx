'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AdminRole } from '@prisma/client';
import {
  ADMIN_API,
  withPagination,
  type AdminMediaType,
} from '@/lib/admin-ui/endpoints';
import { adminApiFetch } from '@/lib/admin-ui/api-client';
import { canPublishMedia, canReviewMedia } from '@/lib/admin-ui/permissions';
import { extractList, toAdminMediaRow, type AdminMediaRow } from '@/lib/admin-ui/types';
import { ConfirmButton } from './ConfirmButton';
import { PublishedBadge, StatusBadge } from './StatusBadge';
import styles from './admin.module.css';

/**
 * Medya durum satırı eylemleri — approve/reject/publish/unpublish.
 *
 * ⚠ GÜVENLİK NOTU: Buton görünürlüğü rol bazlı UX'tir; sunucu her isteği
 * requireRole(['CONTENT_ADMIN','SUPER_ADMIN']) + CSRF + cityAccess ile
 * denetler. Publish yalnızca publish-gate (CLEAN + APPROVED) geçen
 * kayıtlarda başarılı olur — bu butonlar sunucu kontrolünü BYPASS EDEMEZ
 * (spec §10.4, §5.2 separation of duties).
 */
export function MediaRowActions({
  role,
  mediaType,
  row,
  onDone,
}: {
  role: AdminRole;
  mediaType: AdminMediaType;
  row: AdminMediaRow;
  onDone: () => void;
}) {
  const mayReview = canReviewMedia(role);
  const mayPublish = canPublishMedia(role);
  if (!mayReview && !mayPublish) return null;

  const run = (action: 'approve' | 'reject' | 'publish' | 'unpublish') => () =>
    adminApiFetch(ADMIN_API.mediaAction(mediaType, row.id, action), {
      method: 'POST',
    });

  return (
    <span className={styles.actions}>
      {mayReview ? (
        <>
          <ConfirmButton
            label="Onayla"
            confirmMessage="Kayıt onaylansın mı? (Moderasyon durumu APPROVED olur.)"
            action={run('approve')}
            onDone={onDone}
          />
          <ConfirmButton
            label="Reddet"
            danger
            confirmMessage="Kayıt reddedilsin mi? (Moderasyon durumu REJECTED olur.)"
            action={run('reject')}
            onDone={onDone}
          />
        </>
      ) : null}
      {mayPublish ? (
        row.published ? (
          <ConfirmButton
            label="Yayından Kaldır"
            danger
            confirmMessage="Kayıt yayından kaldırılsın mı? Public URL karantina referansına döner."
            action={run('unpublish')}
            onDone={onDone}
          />
        ) : (
          <ConfirmButton
            label="Yayınla"
            confirmMessage="Kayıt yayınlanacak (temiz tarama + onay gerekir). Devam edilsin mi?"
            action={run('publish')}
            onDone={onDone}
          />
        )
      ) : null}
    </span>
  );
}

/**
 * Medya durum listesi — karantina/tarama/yayın durumları (§5.4).
 * Liste endpoint'i sözleşme beklemededir; hazır değilken güvenli degrade.
 */
export function MediaStatusList({
  mediaType,
  role,
  title,
}: {
  mediaType: AdminMediaType;
  role: AdminRole;
  title: string;
}) {
  const [rows, setRows] = useState<AdminMediaRow[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable'>('loading');

  const load = useCallback(async () => {
    setState('loading');
    const result = await adminApiFetch<unknown>(
      `${ADMIN_API.mediaList(mediaType)}${withPagination({})}`,
    );
    if (result.ok) {
      setRows(
        extractList(result.data)
          .map(toAdminMediaRow)
          .filter((row): row is AdminMediaRow => row !== null),
      );
      setState('ready');
    } else {
      setRows([]);
      setState('unavailable');
    }
  }, [mediaType]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <h2 className={styles.sectionTitle}>{title}</h2>
      {state === 'unavailable' ? (
        <div className={`${styles.notice} ${styles.noticeInfo}`}>
          Medya liste API&apos;si henüz hazır değil (yakında). Upload yine yapılabilir; kayıtlar
          sunucuda karantina/pending durumunda tutulur.
        </div>
      ) : null}
      <div className={styles.actions}>
        <button type="button" className={styles.btn} onClick={() => void load()}>
          Yenile
        </button>
      </div>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Ad</th>
            <th>Yayın</th>
            <th>Moderasyon</th>
            <th>Tarama</th>
            <th>İşlemler</th>
          </tr>
        </thead>
        <tbody>
          {state === 'loading' ? (
            <tr>
              <td colSpan={5} className={styles.muted}>
                Yükleniyor…
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={5} className={styles.muted}>
                Kayıt yok.
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.id}>
                <td>{row.title}</td>
                <td>
                  <PublishedBadge published={row.published} />
                </td>
                <td>
                  <StatusBadge value={row.moderationStatus} />
                </td>
                <td>
                  <StatusBadge value={row.malwareScanStatus} />
                </td>
                <td>
                  <MediaRowActions
                    role={role}
                    mediaType={mediaType}
                    row={row}
                    onDone={() => void load()}
                  />
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
