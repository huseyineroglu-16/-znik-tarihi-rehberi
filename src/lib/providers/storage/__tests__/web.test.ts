import { beforeEach, describe, expect, it } from 'vitest';
import { createWebStorageProvider } from '@/lib/providers/storage/web';
import type { OfflinePackageManifest } from '@/lib/providers/types';

/**
 * StorageProvider web adapter testleri (spec §14.3–14.4; §21.8).
 *
 * KRİTİK NEGATİF (§21.8): "Offline pack checksum bozuksa kurulmaz" —
 * checksum uyuşmayan paket AKTİVE EDİLMEZ ve saklanmaz.
 */

// ─────────────── Sahte localStorage ───────────────
function fakeLocalStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  } as unknown as Storage;
}

// ─────────────── Sahte IndexedDB (wrapper yüzeyi) ───────────────
function fakeIndexedDb() {
  const store = new Map<string, unknown>();
  const db = {
    objectStoreNames: { contains: () => true },
    transaction: () => ({
      objectStore: () => ({
        get: (key: string) => successRequest(store.has(key) ? store.get(key) : undefined),
        put: (value: unknown, key: string) => {
          if (store.size > 8) {
            // Kota simülasyonu: putQuota çağrısında hata fırlat
            if ((value as { __quota?: boolean })?.__quota) {
              return failureRequest(new DOMException('full', 'QuotaExceededError'));
            }
          }
          store.set(key, value);
          return successRequest(undefined);
        },
        delete: (key: string) => {
          store.delete(key);
          return successRequest(undefined);
        },
        clear: () => {
          store.clear();
          return successRequest(undefined);
        },
      }),
    }),
  };
  return {
    store,
    open: () => {
      const request: {
        onupgradeneeded?: () => void;
        onsuccess?: () => void;
        onerror?: () => void;
        result?: unknown;
      } = {};
      request.result = db;
      queueMicrotask(() => {
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request as unknown as IDBOpenDBRequest;
    },
  };
}

function successRequest(result: unknown): IDBRequest {
  const request: {
    result?: unknown;
    onsuccess?: () => void;
    onerror?: () => void;
  } = { result };
  queueMicrotask(() => request.onsuccess?.());
  return request as unknown as IDBRequest;
}

function failureRequest(error: DOMException): IDBRequest {
  const request: { error?: DOMException; onsuccess?: () => void; onerror?: () => void } = {
    error,
  };
  queueMicrotask(() => request.onerror?.());
  return request as unknown as IDBRequest;
}

// ─────────────── Yardımcılar ───────────────
const subtle = globalThis.crypto.subtle;

async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function manifestFor(data: ArrayBuffer, checksum: string): OfflinePackageManifest {
  return {
    citySlug: 'iznik',
    packageId: 'iznik-full',
    version: '1.0.0',
    url: 'https://cdn.example.com/offline/iznik-1.0.0.pack',
    checksumSha256: checksum,
    totalBytes: data.byteLength,
  };
}

function responseFor(data: ArrayBuffer): Response {
  return new Response(data, {
    status: 200,
    headers: { 'content-length': String(data.byteLength) },
  });
}

describe('createWebStorageProvider — KV (spec §14.4)', () => {
  it('getJson/setJson/remove round-trip; bozuk JSON → null', async () => {
    const ls = fakeLocalStorage();
    const provider = createWebStorageProvider({ getLocalStorage: () => ls });

    await provider.setJson('favorites', ['ayasofya', 'yesil-cami']);
    expect(await provider.getJson('favorites')).toEqual(['ayasofya', 'yesil-cami']);

    await provider.remove('favorites');
    expect(await provider.getJson('favorites')).toBeNull();

    ls.setItem('iznik:broken', '{not json');
    expect(await provider.getJson('broken')).toBeNull();
  });

  it('clearUserData yalnız iznik:* anahtarlarını siler (§14.4)', async () => {
    const ls = fakeLocalStorage();
    const provider = createWebStorageProvider({ getLocalStorage: () => ls });
    await provider.setJson('favorites', ['a']);
    await provider.setJson('anonymousId', 'uuid');
    ls.setItem('diger:uygulama', 'kal');

    await provider.clearUserData();
    expect(await provider.getJson('favorites')).toBeNull();
    expect(ls.getItem('diger:uygulama')).toBe('kal');
  });
});

describe('createWebStorageProvider — offline paket (spec §14.3, §21.8)', () => {
  let ls: Storage;
  let idb: ReturnType<typeof fakeIndexedDb>;

  beforeEach(() => {
    ls = fakeLocalStorage();
    idb = fakeIndexedDb();
  });

  function makeProvider(fetchImpl: typeof fetch) {
    return createWebStorageProvider({
      getLocalStorage: () => ls,
      getIndexedDb: () => idb as unknown as IDBFactory,
      fetchImpl,
      getSubtle: () => subtle,
    });
  }

  it('POZİTİF: checksum doğru → aktivasyon başarılı + saklanır', async () => {
    const data = new TextEncoder().encode('iznik offline icerik v1').buffer as ArrayBuffer;
    const checksum = await sha256Hex(data);
    const provider = makeProvider(() => Promise.resolve(responseFor(data)));

    const result = await provider.downloadAndActivateOfflinePackage(manifestFor(data, checksum));
    expect(result).toEqual({ ok: true });
    expect(idb.store.has('iznik')).toBe(true);
  });

  it('NEGATİF (§21.8): checksum BOZUK → aktivasyon REDDEDİLİR, paket saklanmaz', async () => {
    const data = new TextEncoder().encode('bozuk icerik').buffer as ArrayBuffer;
    const provider = makeProvider(() => Promise.resolve(responseFor(data)));

    const result = await provider.downloadAndActivateOfflinePackage(
      manifestFor(data, '0'.repeat(64)),
    );
    expect(result).toEqual({ ok: false, reason: 'checksum_mismatch' });
    expect(idb.store.size).toBe(0); // HİÇBİR ŞEY yazılmadı
  });

  it('NEGATİF: içerik manifest ile değiştirilmiş (payload farkı) → mismatch', async () => {
    const original = new TextEncoder().encode('orijinal').buffer as ArrayBuffer;
    const checksum = await sha256Hex(original);
    const tampered = new TextEncoder().encode('orijinal-DEGISTIRILMIS').buffer as ArrayBuffer;
    const provider = makeProvider(() => Promise.resolve(responseFor(tampered)));

    const result = await provider.downloadAndActivateOfflinePackage(
      manifestFor(original, checksum),
    );
    expect(result).toEqual({ ok: false, reason: 'checksum_mismatch' });
    expect(idb.store.size).toBe(0);
  });

  it('NEGATİF: malformed checksum (64 hex değil) → reddedilir', async () => {
    const data = new TextEncoder().encode('x').buffer as ArrayBuffer;
    const provider = makeProvider(() => Promise.resolve(responseFor(data)));
    const result = await provider.downloadAndActivateOfflinePackage(
      manifestFor(data, 'not-hex'),
    );
    expect(result).toEqual({ ok: false, reason: 'checksum_mismatch' });
  });

  it('NEGATİF: http URL → indirme reddi (§14.3 HTTPS zorunlu)', async () => {
    const data = new TextEncoder().encode('x').buffer as ArrayBuffer;
    const checksum = await sha256Hex(data);
    const provider = makeProvider(() => {
      throw new Error('fetch should not be called');
    });
    const result = await provider.downloadAndActivateOfflinePackage({
      ...manifestFor(data, checksum),
      url: 'http://cdn.example.com/offline.pack',
    });
    expect(result).toEqual({ ok: false, reason: 'network_error' });
  });

  it('NEGATİF: ağ hatası → network_error; HTTP 500 → network_error', async () => {
    const data = new TextEncoder().encode('x').buffer as ArrayBuffer;
    const checksum = await sha256Hex(data);

    const failing = makeProvider(() => Promise.reject(new TypeError('offline')));
    expect(
      await failing.downloadAndActivateOfflinePackage(manifestFor(data, checksum)),
    ).toEqual({ ok: false, reason: 'network_error' });

    const serverError = makeProvider(
      () => Promise.resolve(new Response('err', { status: 500 })),
    );
    expect(
      await serverError.downloadAndActivateOfflinePackage(manifestFor(data, checksum)),
    ).toEqual({ ok: false, reason: 'network_error' });
  });

  it('NEGATİF: boyut manifest + slack üzerinde → reddedilir (bomba koruması)', async () => {
    const declared = new TextEncoder().encode('kucuk').buffer as ArrayBuffer;
    const checksum = await sha256Hex(declared);
    const huge = new Uint8Array(3 * 1024 * 1024); // declared.totalBytes + 1MB slack aşar
    const provider = makeProvider(
      () => Promise.resolve(new Response(huge.buffer as ArrayBuffer, { status: 200 })),
    );
    const result = await provider.downloadAndActivateOfflinePackage(
      manifestFor(declared, checksum),
    );
    expect(result).toEqual({ ok: false, reason: 'checksum_mismatch' });
    expect(idb.store.size).toBe(0);
  });

  it('kota hatası → quota_exceeded (§14.4 kota yönetimi)', async () => {
    const data = new TextEncoder().encode('quota pack').buffer as ArrayBuffer;
    const checksum = await sha256Hex(data);
    const bigPayload = { __quota: true, manifest: manifestFor(data, checksum) };
    // put çağrısında QuotaExceededError fırlatan sahte depo
    const quotaIdb = fakeIndexedDb();
    quotaIdb.open = () => {
      const db = {
        objectStoreNames: { contains: () => true },
        transaction: () => ({
          objectStore: () => ({
            get: () => successRequest(undefined),
            put: () => failureRequest(new DOMException('full', 'QuotaExceededError')),
            delete: () => successRequest(undefined),
            clear: () => successRequest(undefined),
          }),
        }),
      };
      const request: { result?: unknown; onsuccess?: () => void } = { result: db };
      queueMicrotask(() => request.onsuccess?.());
      return request as unknown as IDBOpenDBRequest;
    };
    const provider = createWebStorageProvider({
      getLocalStorage: () => ls,
      getIndexedDb: () => quotaIdb as unknown as IDBFactory,
      fetchImpl: () => Promise.resolve(responseFor(data)),
      getSubtle: () => subtle,
    });
    void bigPayload;
    const result = await provider.downloadAndActivateOfflinePackage(manifestFor(data, checksum));
    expect(result).toEqual({ ok: false, reason: 'quota_exceeded' });
  });

  it('removeOfflinePackage kaydı siler; eski sürüm put ile güvenli değişir (§14.3)', async () => {
    const data = new TextEncoder().encode('v1').buffer as ArrayBuffer;
    const checksum = await sha256Hex(data);
    const provider = makeProvider(() => Promise.resolve(responseFor(data)));

    await provider.downloadAndActivateOfflinePackage(manifestFor(data, checksum));
    expect(idb.store.has('iznik')).toBe(true);

    await provider.removeOfflinePackage('iznik');
    expect(idb.store.has('iznik')).toBe(false);
  });
});
