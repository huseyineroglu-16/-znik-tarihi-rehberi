'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  LanguageCode,
  OfflinePackageManifest,
} from '@/lib/providers/types';

/**
 * OfflinePackagesPanel — /{city}/indir yuvası (spec §14.3 tüketim tarafı).
 *
 * Güvenlik:
 *  - Paket listesi kanonik public API'den (GET /api/cities/{slug}/
 *    offline-packages — published şehir kontrolü server-side).
 *  - İndirme + AKTİVASYON StorageProvider üzerinden: SHA-256 checksum
 *    doğrulaması OLMADAN aktivasyon MÜMKÜN DEĞİLDİR (spec §14.3; provider
 *    içinde zorlanır — bu UI o kuralı bypass edemez).
 *  - Bozuk paket (checksum_mismatch) → açık red UI'ı; paket kurulmaz.
 *  - Kota/network hataları ayrı kullanıcı mesajları.
 */

interface PackageRow {
  readonly manifest: OfflinePackageManifest;
  readonly status: 'idle' | 'downloading' | 'active' | 'error';
  readonly errorReason?: 'checksum_mismatch' | 'quota_exceeded' | 'network_error';
}

interface OfflinePackagesPanelProps {
  readonly citySlug: string;
  readonly lang: LanguageCode;
}

/** Aktif paket işareti (yalnız başarılı aktivasyon SONRASI yazılır). */
const activeKey = (citySlug: string): string => `offline-active:${citySlug}`;

function formatBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function OfflinePackagesPanel({ citySlug, lang }: OfflinePackagesPanelProps) {
  const [rows, setRows] = useState<PackageRow[]>([]);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');

  const load = useCallback(async () => {
    setLoadState('loading');
    try {
      const response = await fetch(
        `/api/cities/${encodeURIComponent(citySlug)}/offline-packages`,
        { credentials: 'same-origin' },
      );
      if (!response.ok) {
        setLoadState('error');
        return;
      }
      const body = (await response.json()) as { packages?: OfflinePackageManifest[] };
      const { getProviderRegistry } = await import('@/lib/providers/registry');
      const storage = getProviderRegistry().storage;
      const active = await storage.getJson(activeKey(citySlug));
      const activeId = typeof active === 'string' ? active : null;
      setRows(
        (body.packages ?? []).map((manifest) => ({
          manifest,
          status: manifest.packageId === activeId ? 'active' : 'idle',
        })),
      );
      setLoadState('ready');
    } catch {
      setLoadState('error');
    }
  }, [citySlug]);

  useEffect(() => {
    void load();
  }, [load]);

  const download = useCallback(
    async (manifest: OfflinePackageManifest) => {
      setRows((prev) =>
        prev.map((row) =>
          row.manifest.packageId === manifest.packageId
            ? { ...row, status: 'downloading', errorReason: undefined }
            : row,
        ),
      );
      const { getProviderRegistry } = await import('@/lib/providers/registry');
      const storage = getProviderRegistry().storage;
      // Checksum doğrulaması PROVIDER içinde zorunludur (spec §14.3);
      // başarısızsa paket saklanmaz/aktive edilmez.
      const result = await storage.downloadAndActivateOfflinePackage(manifest);
      if (result.ok) {
        await storage.setJson(activeKey(citySlug), manifest.packageId);
      }
      setRows((prev) =>
        prev.map((row) => {
          if (row.manifest.packageId === manifest.packageId) {
            return {
              ...row,
              status: result.ok ? 'active' : 'error',
              ...(result.ok ? {} : { errorReason: result.reason }),
            };
          }
          // Yeni paket etkinleştiğinde önceki etkin satırın durumu sıfırlanır.
          if (result.ok && row.status === 'active') {
            return { ...row, status: 'idle', errorReason: undefined };
          }
          return row;
        }),
      );
    },
    [citySlug],
  );

  const remove = useCallback(
    async (manifest: OfflinePackageManifest) => {
      const { getProviderRegistry } = await import('@/lib/providers/registry');
      const storage = getProviderRegistry().storage;
      await storage.removeOfflinePackage(citySlug);
      await storage.remove(activeKey(citySlug));
      setRows((prev) =>
        prev.map((row) =>
          row.manifest.packageId === manifest.packageId
            ? { ...row, status: 'idle', errorReason: undefined }
            : row,
        ),
      );
    },
    [citySlug],
  );

  const labels =
    lang === 'en'
      ? {
          title: 'Offline packages',
          empty: 'No offline packages are published for this city yet.',
          error: 'Package list could not be loaded.',
          retry: 'Retry',
          version: 'Version',
          size: 'Size',
          download: 'Download & activate',
          downloading: 'Downloading and verifying (SHA-256)…',
          active: 'Active — available offline',
          remove: 'Remove',
          checksumFailed:
            'Package rejected: checksum verification failed (corrupted package). It was NOT activated.',
          quotaFailed: 'Not enough storage on this device.',
          networkFailed: 'Download failed. Check your connection and try again.',
        }
      : {
          title: 'Offline paketler',
          empty: 'Bu şehir için henüz yayınlanmış offline paket yok.',
          error: 'Paket listesi yüklenemedi.',
          retry: 'Yeniden dene',
          version: 'Sürüm',
          size: 'Boyut',
          download: 'İndir ve etkinleştir',
          downloading: 'İndiriliyor ve doğrulanıyor (SHA-256)…',
          active: 'Etkin — çevrimdışı kullanılabilir',
          remove: 'Kaldır',
          checksumFailed:
            'Paket reddedildi: checksum doğrulaması başarısız (bozuk paket). EtkinleştirilMEDİ.',
          quotaFailed: 'Cihazda yeterli depolama alanı yok.',
          networkFailed: 'İndirme başarısız. Bağlantını kontrol edip tekrar dene.',
        };

  return (
    <div
      data-offline-packages-panel={citySlug}
      data-offline-packages-slot={citySlug}
      className="offline-packages"
    >
      <h2>{labels.title}</h2>
      {loadState === 'loading' ? (
        <p role="status">…</p>
      ) : loadState === 'error' ? (
        <p role="alert">
          {labels.error}{' '}
          <button type="button" onClick={() => void load()}>
            {labels.retry}
          </button>
        </p>
      ) : rows.length === 0 ? (
        <p>{labels.empty}</p>
      ) : (
        <ul>
          {rows.map(({ manifest, status, errorReason }) => (
            <li key={manifest.packageId} data-package-status={status}>
              <span>
                {manifest.citySlug} · {labels.version} {manifest.version} ·{' '}
                {labels.size} {formatBytes(manifest.totalBytes)}
              </span>
              {status === 'idle' ? (
                <button type="button" onClick={() => void download(manifest)}>
                  {labels.download}
                </button>
              ) : null}
              {status === 'downloading' ? (
                <span role="status">{labels.downloading}</span>
              ) : null}
              {status === 'active' ? (
                <>
                  <span>{labels.active}</span>
                  <button type="button" onClick={() => void remove(manifest)}>
                    {labels.remove}
                  </button>
                </>
              ) : null}
              {status === 'error' && errorReason ? (
                <>
                  <span role="alert">
                    {errorReason === 'checksum_mismatch'
                      ? labels.checksumFailed
                      : errorReason === 'quota_exceeded'
                        ? labels.quotaFailed
                        : labels.networkFailed}
                  </span>
                  <button type="button" onClick={() => void download(manifest)}>
                    {labels.retry}
                  </button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
