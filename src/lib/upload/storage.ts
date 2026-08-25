/**
 * Upload storage soyutlaması (spec §10.1 "Quarantine ve production storage
 * ayrılır", "Dosyalar uygulama kök dizinine yazılmaz", "Dosya adı rastgele
 * yeniden üretilir", "Orijinal dosya adı ... URL/path olarak kullanılmaz").
 *
 * Sahiplik: upload-media-security uygulaması (backend-api).
 *
 * Arayüz S3-uyumludur (put/copy/delete + public URL); v1'de local-filesystem
 * geliştirme implementasyonu gelir. Üretimde S3 uyumlu implementasyon aynı
 * arayüzün arkasına infra-deployment koordinasyonuyla bağlanır (iki ayrı
 * bucket: quarantine PRIVATE + public PUBLIC/CDN — .env.example'deki
 * S3_BUCKET_QUARANTINE / S3_BUCKET_PUBLIC).
 *
 * Güvenlik özellikleri:
 *  - Anahtarlar sunucu tarafından üretilir: `${yyyy}/${uuid}.${ext}` —
 *    kullanıcı girdisi path'e ASLA girmez (path traversal yüzeyi yok).
 *  - Karantina ve public alanlar FİZİKSEL ayrı dizinlerdir; karantina
 *    dosyaları public URL üretilemez.
 *  - Local impl uygulama kök dizinine YAZMAZ (env ile verilen kök; varsayılan
 *    os.tmpdir() altında). Dosyalar 0644 moduyla yazılır (executable bit YOK).
 *  - Content-Disposition güvenlidir: sabit, tür bazlı değer — kullanıcı
 *    dosya adından TÜRETİLMEZ (header injection yüzeyi yok).
 */

import { mkdir, readFile, writeFile, rm, copyFile, chmod } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { generateStorageKey, isValidStorageKey } from './storage-key';

// Anahtar biçim/üretim politikasının TEK kaynağı storage-key.ts'dir
// (ortam-saf; client bundle'a girebilir). Geriye dönük uyumluluk için
// buradan re-export edilir — kopya YOK (AGENTS.md §4).
export { generateStorageKey, isValidStorageKey };

export interface StoredObject {
  /** Depolama anahtarı: `${yyyy}/${uuid}.${ext}`. */
  key: string;
  sizeBytes: number;
  contentType: string;
}

export interface PromotedObject {
  key: string;
  /** Public CDN/storage URL — yalnızca promote (publish) sonrası üretilir. */
  url: string;
}

export interface UploadStorage {
  /** Dosyayı KARANTİNA alanına yazar (public erişilemez). */
  putQuarantine(
    data: Uint8Array,
    options: { contentType: string; extension: string },
  ): Promise<StoredObject>;
  /**
   * Karantina nesnesini PUBLIC alana kopyalar ve public URL döner.
   * Karantina kopyası silinmez (inceleme/geri alma için kalır).
   */
  promoteToPublic(
    key: string,
    options: { contentType: string },
  ): Promise<PromotedObject>;
  /** Karantina nesnesini siler (rollback temizliği). */
  deleteQuarantine(key: string): Promise<void>;
  /**
   * Public nesneyi revoke eder. Local implementasyon dosyayı siler; CDN/S3
   * implementasyonu aynı çağrıyı provider purge/invalidation hook'una bağlar.
   */
  deletePublic(key: string): Promise<void>;
  /**
   * PUBLIC alandaki nesneyi okur (yerel media route'u; karantina alanına
   * ASLA dokunmaz). Anahtar geçersizse hata fırlatır; nesne yoksa null.
   */
  readPublic(key: string): Promise<Uint8Array | null>;
  /** Public URL üretir (CDN base + key). */
  publicUrlForKey(key: string): string;
}

/**
 * Compensate a partially completed publish operation.
 *
 * Promotion is deliberately not coupled to a database transaction: object
 * storage and the database are separate trust boundaries.  Callers therefore
 * retain every key as soon as promotion is attempted and invoke this helper
 * on every later failure.  deletePublic is required to be idempotent by the
 * storage contract, so retrying a failed compensation is safe.
 */
export async function compensatePublicPromotions(
  storage: UploadStorage,
  keys: Iterable<string>,
): Promise<void> {
  const results = await Promise.allSettled(
    Array.from(new Set(keys), (key) => storage.deletePublic(key)),
  );
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('[storage] public promotion compensation failed', {
        error: result.reason instanceof Error ? result.reason.message : String(result.reason),
      });
    }
  }
}

/**
 * Tür bazlı güvenli Content-Disposition (§10.1 "Upload edilen dosya execute
 * edilemez" ruhu + header injection önleme). Değerler SABİT — kullanıcı
 * girdisinden türetilmez. Görseller inline (poster önizleme), diğerleri
 * attachment (tarayıcıda asla çalıştırılmaz).
 */
export function safeContentDisposition(contentType: string): string {
  if (contentType.startsWith('image/')) {
    return 'inline';
  }
  return 'attachment';
}

// ─────────────────────────── Local filesystem (dev) implementasyonu ───────────────────────────

export class LocalFileUploadStorage implements UploadStorage {
  private readonly quarantineDir: string;
  private readonly publicDir: string;

  /**
   * @param root Depolama kökü — UYGULAMA KÖKÜ DIŞINDA bir dizin olmalıdır
   * (§10.1). Varsayılan: os.tmpdir()/iznik-upload-storage.
   */
  constructor(root: string) {
    this.quarantineDir = path.join(root, 'quarantine');
    this.publicDir = path.join(root, 'public');
  }

  private resolve(dir: string, key: string): string {
    if (!isValidStorageKey(key)) {
      throw new Error('Invalid storage key.');
    }
    // Anahtar biçimi doğrulandı; path.join yine de normalize edilmiş parçalarla
    // çağrılır (savunma derinliği — '..' anahtarda zaten mümkün değil).
    return path.join(dir, key.split('/').map((segment) => path.basename(segment)).join(path.sep));
  }

  async putQuarantine(
    data: Uint8Array,
    options: { contentType: string; extension: string },
  ): Promise<StoredObject> {
    const key = generateStorageKey(options.extension);
    const target = this.resolve(this.quarantineDir, key);
    await mkdir(path.dirname(target), { recursive: true });
    // 0644: owner read/write, diğerleri read — executable bit YOK.
    await writeFile(target, data, { mode: 0o644 });
    return { key, sizeBytes: data.length, contentType: options.contentType };
  }

  async promoteToPublic(
    key: string,
    options: { contentType: string },
  ): Promise<PromotedObject> {
    const source = this.resolve(this.quarantineDir, key);
    const target = this.resolve(this.publicDir, key);
    await mkdir(path.dirname(target), { recursive: true });
    // copyFile'ın 3. parametresi chmod DEĞİL (fs.constants COPYFILE_* bitleri;
    // 0o644 gibi değerler 'mode is out of range' fırlatır). İzin ayrıca chmod
    // ile ayarlanır — 0644: executable bit YOK (§10.1).
    await copyFile(source, target);
    await chmod(target, 0o644);
    return { key, url: this.publicUrlForKey(key) };
  }

  async deleteQuarantine(key: string): Promise<void> {
    await rm(this.resolve(this.quarantineDir, key), { force: true });
  }

  async deletePublic(key: string): Promise<void> {
    // Public ve quarantine kökleri fiziksel olarak ayrıdır. force=true
    // idempotent revoke sağlar; geçersiz anahtar yine resolve() tarafından
    // reddedilir.
    await rm(this.resolve(this.publicDir, key), { force: true });
  }

  async readPublic(key: string): Promise<Uint8Array | null> {
    // resolve() anahtarı isValidStorageKey ile ZORUNLU doğrular — bu metot
    // yalnızca publicDir'e erişir; karantina alanı bu yoldan servis EDİLEMEZ.
    try {
      return await readFile(this.resolve(this.publicDir, key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  publicUrlForKey(key: string): string {
    if (!isValidStorageKey(key)) {
      throw new Error('Invalid storage key.');
    }
    const base = process.env.NEXT_PUBLIC_CDN_BASE_URL;
    if (base && /^https:\/\//.test(base)) {
      return `${base.replace(/\/+$/, '')}/media/${key}`;
    }
    if (process.env.NODE_ENV !== 'production') {
      // Dev fallback (§10.4 yerel geliştirme): CDN env'siz same-origin yerel
      // media route'u (GET /media/public/[...key]) — yalnızca PUBLIC alanı
      // servis eder. Üretimde bu dal ASLA çalışmaz (aşağıdaki fail-closed).
      return `/media/public/${key}`;
    }
    // Üretim fail-closed: CDN env ZORUNLU — gerçek CDN sunumu infra'nın
    // sorumluluğudur; env'siz publish sessiz URL üretimiyle GEÇEMEZ.
    throw new Error('NEXT_PUBLIC_CDN_BASE_URL is required in production.');
  }
}

// ─────────────────────────── Varsayılan instance ───────────────────────────

const globalForStorage = globalThis as unknown as {
  __iznikUploadStorage: UploadStorage | undefined;
};

function createDefaultStorage(): UploadStorage {
  // Local storage is intentionally a development/test implementation only.
  // There is no production S3/CDN adapter in this deployment until the
  // infrastructure owner supplies one; silently writing to local disk would
  // make a successful publish appear public while it is not CDN-backed.
  if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test') {
    throw new Error('Upload storage is not configured.');
  }
  return new LocalFileUploadStorage(
    process.env.UPLOAD_LOCAL_STORAGE_DIR ?? path.join(os.tmpdir(), 'iznik-upload-storage'),
  );
}

/**
 * Kanonik storage instance'ı (her çağrıda global'den okunur — test override
 * desteği). Kök: UPLOAD_LOCAL_STORAGE_DIR env'i; varsayılan os.tmpdir() altı
 * (uygulama köküne YAZILMAZ — §10.1).
 */
export function getUploadStorage(): UploadStorage {
  return globalForStorage.__iznikUploadStorage ?? createDefaultStorage();
}

/** Yalnızca test: kanonik instance'ı değiştirir/kaldırır. */
export function setUploadStorageForTests(storage: UploadStorage | undefined): void {
  globalForStorage.__iznikUploadStorage = storage;
}

/** Test/inceleme yardımcıları (üretim kodu çağırmaz). */
export const __testHooks = { readFile };
