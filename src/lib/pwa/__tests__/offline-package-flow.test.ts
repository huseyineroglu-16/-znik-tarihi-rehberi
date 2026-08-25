import { beforeEach, describe, expect, it } from 'vitest';
import { createWebStorageProvider } from '@/lib/providers/storage/web';
import type { OfflinePackageManifest } from '@/lib/providers/types';

/**
 * §21.8 Offline paket — MANİFEST → İNDİRME → AKTİVASYON zinciri.
 *
 * web.test.ts sağlayıcı BİRİM davranışını (checksum red, kota, https)
 * kapsıyor; bu dosya zinciri UI sözleşmesiyle bağlar:
 * paket listesi API manifest şekli → downloadAndActivateOfflinePackage →
 * (checksum OK) → aktif işareti yazılır / (checksum BOZUK) → reddi +
 * HİÇBİR şey yazılmaz (OfflinePackagesPanel'in result.ok kapısı).
 *
 * Spec §14.3: aktivasyon öncesi SHA-256 checksum doğrulaması ZORUNLU;
 * bozuk paket KURULMAZ.
 */

// ─────────────── Sahte localStorage / IndexedDB (yalnızca test) ───────────────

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
    clear: () => void map.clear(),
  } as unknown as Storage;
}

function successRequest(result: unknown): IDBRequest {
  const request: { result?: unknown; onsuccess?: () => void } = { result };
  queueMicrotask(() => request.onsuccess?.());
  return request as unknown as IDBRequest;
}

function fakeIndexedDb() {
  const store = new Map<string, unknown>();
  const db = {
    objectStoreNames: { contains: () => true },
    transaction: () => ({
      objectStore: () => ({
        get: (key: string) =>
          successRequest(store.has(key) ? store.get(key) : undefined),
        put: (value: unknown, key: string) => {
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
      const request: { result?: unknown; onsuccess?: () => void } = { result: db };
      queueMicrotask(() => request.onsuccess?.());
      return request as unknown as IDBOpenDBRequest;
    },
  };
}

// ─────────────── Yardımcılar ───────────────

const subtle = globalThis.crypto.subtle;

async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** API'nin döndürdüğü manifest sözleşmesi (GET /api/cities/{slug}/offline-packages). */
function apiManifest(
  data: ArrayBuffer,
  checksum: string,
  overrides: Partial<OfflinePackageManifest> = {},
): OfflinePackageManifest {
  return {
    citySlug: 'iznik',
    packageId: 'iznik-full',
    version: '1.0.0',
    url: 'https://cdn.example.com/offline/iznik-1.0.0.pack',
    checksumSha256: checksum,
    totalBytes: data.byteLength,
    ...overrides,
  };
}

/** OfflinePackagesPanel'in aktif paket anahtarı (yalnız aktivasyon SONRASI). */
const activeKey = (citySlug: string): string => `offline-active:${citySlug}`;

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

describe('§21.8 zincir: API manifest → indirme → checksum → aktivasyon', () => {
  it('POZİTİF: geçerli manifest → indirme → SHA-256 OK → aktivasyon + işaret', async () => {
    const data = new TextEncoder().encode('iznik offline paket v1')
      .buffer as ArrayBuffer;
    const checksum = await sha256Hex(data);
    const manifest = apiManifest(data, checksum);
    const provider = makeProvider(
      () => Promise.resolve(new Response(data, { status: 200 })),
    );

    // Zincir: indirme + doğrulama + aktivasyon TEK çağrıda.
    const result = await provider.downloadAndActivateOfflinePackage(manifest);
    expect(result).toEqual({ ok: true });

    // Paket saklandı (IndexedDB) ve panel sözleşmesi gereği aktif işareti
    // yazıldı (OfflinePackagesPanel: result.ok → setJson(activeKey)).
    expect(idb.store.has('iznik')).toBe(true);
    await provider.setJson(activeKey(manifest.citySlug), manifest.packageId);
    expect(await provider.getJson(activeKey(manifest.citySlug))).toBe('iznik-full');
  });

  it('NEGATİF (§21.8): checksum bozuk manifest → aktivasyon RED + paket KURULMAZ + işaret YOK', async () => {
    const data = new TextEncoder().encode('bozuk icerik').buffer as ArrayBuffer;
    const manifest = apiManifest(data, '0'.repeat(64)); // yanlış checksum
    const provider = makeProvider(
      () => Promise.resolve(new Response(data, { status: 200 })),
    );

    const result = await provider.downloadAndActivateOfflinePackage(manifest);
    expect(result).toEqual({ ok: false, reason: 'checksum_mismatch' });

    // HİÇBİR şey yazılmadı: paket yok, aktif işaret yok (panel result.ok
    // kapısı nedeniyle setJson ÇAĞRILMAZ).
    expect(idb.store.size).toBe(0);
    expect(await provider.getJson(activeKey(manifest.citySlug))).toBeNull();
  });

  it('NEGATİF: CDN üzerindeki içerik değiştirilmiş (MITM) → checksum uymaz → red', async () => {
    const original = new TextEncoder().encode('orijinal-paket').buffer as ArrayBuffer;
    const checksum = await sha256Hex(original);
    const tampered = new TextEncoder().encode('orijinal-paket-EVIL').buffer as ArrayBuffer;
    const provider = makeProvider(
      () => Promise.resolve(new Response(tampered, { status: 200 })),
    );

    const result = await provider.downloadAndActivateOfflinePackage(
      apiManifest(original, checksum),
    );
    expect(result).toEqual({ ok: false, reason: 'checksum_mismatch' });
    expect(idb.store.size).toBe(0);
  });

  it('NEGATİF: aktivasyon sonrası removeOfflinePackage → paket + işaret temizlenir', async () => {
    const data = new TextEncoder().encode('v1').buffer as ArrayBuffer;
    const checksum = await sha256Hex(data);
    const provider = makeProvider(
      () => Promise.resolve(new Response(data, { status: 200 })),
    );

    await provider.downloadAndActivateOfflinePackage(apiManifest(data, checksum));
    await provider.setJson(activeKey('iznik'), 'iznik-full');
    expect(idb.store.has('iznik')).toBe(true);

    // Kaldırma akışı: paket + aktif işaret birlikte silinir.
    await provider.removeOfflinePackage('iznik');
    await provider.remove(activeKey('iznik'));
    expect(idb.store.has('iznik')).toBe(false);
    expect(await provider.getJson(activeKey('iznik'))).toBeNull();
  });
});
