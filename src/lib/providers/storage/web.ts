import type {
  CitySlug,
  OfflinePackageActivationResult,
  OfflinePackageManifest,
  StorageProvider,
} from '@/lib/providers/types';

/**
 * Web StorageProvider adapter'ı (spec §14.3–14.4, §15.2).
 *
 * Sahiplik: map-3d-pwa. `localStorage`/`indexedDB` YALNIZCA bu dosyada
 * kullanılır (spec §15.4).
 *
 * Güvenlik (spec §14.3–14.4):
 *  - localStorage'da SECRET/Token ASLA saklanmaz (yalnız düşük hassasiyetli
 *    favoriler/ayarlar/anonymousId; §14.4).
 *  - Offline paket aktivasyonu öncesi SHA-256 checksum doğrulaması ZORUNLU
 *    (§14.3): WebCrypto (crypto.subtle — secure context) ile hesaplanır,
 *    manifest değeriyle birebir eşleşmeyen paket REDDEDİLİR ve saklanmaz.
 *  - Paket indirme yalnız HTTPS (§14.3); boyut manifest.totalBytes + slack
 *    ile sınırlı (bomba/şişirme koruması).
 *  - Aynı şehrin eski paketi put ile güvenli şekilde değiştirilir (§14.3).
 *  - Kota hataları yönetilir (QuotaExceededError → 'quota_exceeded').
 *  - clearUserData: kullanıcı verisini (KV + offline paketler) siler (§14.4).
 */

/** Tüm KV anahtarları bu prefix ile adlandırılır (clearUserData kapsamı). */
export const STORAGE_KEY_PREFIX = 'iznik:';

const OFFLINE_DB_NAME = 'iznik-offline';
const OFFLINE_STORE = 'packages';
/** Manifest boyutunun üzerinde izin verilen slack (metadata/başlık farkları). */
const DOWNLOAD_SLACK_BYTES = 1024 * 1024;
/** Mutlak üst sınır — aşılırsa indirme yarıda kesilir (zip-bomba koruması). */
const MAX_PACKAGE_BYTES = 250 * 1024 * 1024;

// ─────────────────────── Küçük IndexedDB sarmalayıcı ───────────────────────

interface IDBWrapper {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
}

function openOfflineDb(indexedDb: IDBFactory): Promise<IDBWrapper> {
  return new Promise((resolve, reject) => {
    const request = indexedDb.open(OFFLINE_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(OFFLINE_STORE)) {
        db.createObjectStore(OFFLINE_STORE);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      const run = <T>(
        mode: IDBTransactionMode,
        op: (store: IDBObjectStore) => IDBRequest<T>,
      ): Promise<T> =>
        new Promise((res, rej) => {
          const tx = db.transaction(OFFLINE_STORE, mode);
          const req = op(tx.objectStore(OFFLINE_STORE));
          req.onsuccess = () => res(req.result);
          req.onerror = () => rej(req.error ?? new Error('idb request failed'));
        });
      resolve({
        get: (key) => run('readonly', (s) => s.get(key)),
        put: (key, value) =>
          run('readwrite', (s) => s.put(value, key)).then(() => undefined),
        delete: (key) =>
          run('readwrite', (s) => s.delete(key)).then(() => undefined),
        clear: () =>
          run('readwrite', (s) => s.clear()).then(() => undefined),
      });
    };
    request.onerror = () => reject(request.error ?? new Error('idb open failed'));
  });
}

function isQuotaError(err: unknown): boolean {
  return (
    err instanceof DOMException &&
    (err.name === 'QuotaExceededError' || err.name === 'QuotaExceeded')
  );
}

const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

async function sha256Hex(
  data: ArrayBuffer,
  subtle: SubtleCrypto,
): Promise<string> {
  const digest = await subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

interface StoredPackage {
  readonly manifest: OfflinePackageManifest;
  readonly data: ArrayBuffer;
  readonly activatedAtMs: number;
}

export interface WebStorageDeps {
  /** Test enjeksiyonu; varsayılan: global localStorage (yoksa hata). */
  getLocalStorage?: () => Storage | null;
  /** Test enjeksiyonu; varsayılan: global indexedDB (yoksa null). */
  getIndexedDb?: () => IDBFactory | null;
  /** Test enjeksiyonu; varsayılan: globalThis.fetch. */
  fetchImpl?: typeof fetch;
  /** Test enjeksiyonu; varsayılan: globalThis.crypto.subtle. */
  getSubtle?: () => SubtleCrypto;
}

export function createWebStorageProvider(deps: WebStorageDeps = {}): StorageProvider {
  const getLs = deps.getLocalStorage ?? (() => {
    return typeof localStorage === 'undefined' ? null : localStorage;
  });
  const getIdb = deps.getIndexedDb ?? (() => {
    return typeof indexedDB === 'undefined' ? null : indexedDB;
  });
  const doFetch = deps.fetchImpl ?? fetch;
  const getSubtle =
    deps.getSubtle ??
    (() => {
      const subtle = globalThis.crypto?.subtle;
      if (!subtle) throw new Error('storage: crypto.subtle unavailable');
      return subtle;
    });

  async function offlineStore(): Promise<IDBWrapper | null> {
    const idb = getIdb();
    if (!idb) return null;
    try {
      return await openOfflineDb(idb);
    } catch {
      return null;
    }
  }

  return {
    async getJson(key: string): Promise<unknown> {
      const ls = getLs();
      if (!ls) return null;
      try {
        const raw = ls.getItem(STORAGE_KEY_PREFIX + key);
        if (raw === null) return null;
        return JSON.parse(raw) as unknown;
      } catch {
        // Bozuk JSON → yok say (§14.4 "depolanan JSON validate edilir" —
        // çağıran shape kontrolünü yapar; provider bozuk veri İLETMEZ).
        return null;
      }
    },

    async setJson(key: string, value: unknown): Promise<void> {
      const ls = getLs();
      if (!ls) return;
      try {
        ls.setItem(STORAGE_KEY_PREFIX + key, JSON.stringify(value));
      } catch (err) {
        if (isQuotaError(err)) {
          throw new Error('storage: quota exceeded');
        }
        throw err;
      }
    },

    async remove(key: string): Promise<void> {
      const ls = getLs();
      if (!ls) return;
      ls.removeItem(STORAGE_KEY_PREFIX + key);
    },

    async clearUserData(): Promise<void> {
      // 1) Tüm iznik:* KV anahtarları (§14.4)
      const ls = getLs();
      if (ls) {
        const doomed: string[] = [];
        for (let i = 0; i < ls.length; i++) {
          const key = ls.key(i);
          if (key && key.startsWith(STORAGE_KEY_PREFIX)) doomed.push(key);
        }
        for (const key of doomed) ls.removeItem(key);
      }
      // 2) Offline paket deposu
      const store = await offlineStore();
      if (store) await store.clear().catch(() => undefined);
    },

    async downloadAndActivateOfflinePackage(
      manifest: OfflinePackageManifest,
    ): Promise<OfflinePackageActivationResult> {
      // ---- 0) Manifest ön koşulları (fail-closed) ----
      if (!manifest.checksumSha256) return { ok: false, reason: 'checksum_mismatch' };
      const expected = manifest.checksumSha256.trim().toLowerCase();
      if (!SHA256_HEX_PATTERN.test(expected)) {
        return { ok: false, reason: 'checksum_mismatch' };
      }
      let packageUrl: URL;
      try {
        packageUrl = new URL(manifest.url);
      } catch {
        return { ok: false, reason: 'network_error' };
      }
      // §14.3: paket indirme HTTPS üzerinden yapılır.
      if (packageUrl.protocol !== 'https:') {
        return { ok: false, reason: 'network_error' };
      }
      const store = await offlineStore();
      if (!store) return { ok: false, reason: 'network_error' };

      // ---- 1) İndirme (boyut sınırlı) ----
      let response: Response;
      try {
        response = await doFetch(manifest.url, { credentials: 'omit' });
      } catch {
        return { ok: false, reason: 'network_error' };
      }
      if (!response.ok) return { ok: false, reason: 'network_error' };

      const declaredCap = Math.min(
        manifest.totalBytes + DOWNLOAD_SLACK_BYTES,
        MAX_PACKAGE_BYTES,
      );
      try {
        const contentLength = Number.parseInt(
          response.headers.get('content-length') ?? '',
          10,
        );
        if (Number.isFinite(contentLength) && contentLength > declaredCap) {
          return { ok: false, reason: 'checksum_mismatch' };
        }
        const data = await readCapped(response.body, declaredCap);
        if (data === null) return { ok: false, reason: 'checksum_mismatch' };

        // ---- 2) SHA-256 checksum doğrulaması (aktivasyon ÖNCESİ, §14.3) ----
        const actual = await sha256Hex(data, getSubtle());
        if (actual !== expected) {
          // Bozuk paket REDDEDİLİR; hiçbir şey saklanmaz/aktive edilmez.
          return { ok: false, reason: 'checksum_mismatch' };
        }

        // ---- 3) Aktivasyon: checksum GEÇTİ → sakla (eski sürüm güvensiz
        //      bırakılmaz; aynı şehir anahtarı üzerine yazılır, §14.3) ----
        const record: StoredPackage = {
          manifest,
          data,
          activatedAtMs: Date.now(),
        };
        await store.put(manifest.citySlug, record);
        return { ok: true };
      } catch (err) {
        if (isQuotaError(err) || (err instanceof Error && err.message === 'storage: quota exceeded')) {
          return { ok: false, reason: 'quota_exceeded' };
        }
        return { ok: false, reason: 'network_error' };
      }
    },

    async removeOfflinePackage(citySlug: CitySlug): Promise<void> {
      const store = await offlineStore();
      if (!store) return;
      await store.delete(citySlug).catch(() => undefined);
    },
  };
}

/** Stream'i cap ile okur; cap aşılırsa null (ret). Body yoksa arrayBuffer(). */
async function readCapped(
  body: ReadableStream<Uint8Array> | null,
  capBytes: number,
): Promise<ArrayBuffer | null> {
  if (!body) {
    throw new Error('storage: empty package body');
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > capBytes) {
      await reader.cancel().catch(() => undefined);
      return null; // boyut manifest ile uyuşmuyor → bozuk paket
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out.buffer;
}
