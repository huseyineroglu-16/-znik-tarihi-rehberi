/**
 * Depolama anahtarı biçim doğrulaması — ORTAM-SAF modül (node builtin
 * import'u YOK; client bundle'a girebilir).
 *
 * Sahiplik: upload-media-security uygulaması (backend-api). Anahtar biçim
 * politikasının TEK kaynağıdır: storage.ts (server) ve cdn-assets.ts
 * (client-safe allowlist) buradan okur — kopya YARATILMAZ (AGENTS.md §4).
 *
 * Biçim: `${yyyy}/${uuid}.${izinli-uzantı}` — kullanıcı girdisi path'e
 * asla girmez; '..' ve kaçış biçimsel olarak imkânsızdır (path traversal
 * yüzeyi yok). Uzantı whitelist'i spec §10.2 ile uyumludur (SVG/executable
 * whitelist'e hiç girmez).
 */

/** Anahtar biçimi: 4 haneli yıl / 36 karakter UUID / izinli uzantı. */
const KEY_PATTERN = /^[0-9]{4}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|avif|mp3|aac|wav|m4a|glb|gltf)$/;

/** Anahtarın biçimini katı biçimde doğrular (path traversal önleme). */
export function isValidStorageKey(key: string): boolean {
  return KEY_PATTERN.test(key);
}

/** Yeni rastgele depolama anahtarı üretir (crypto.randomUUID — web+node). */
export function generateStorageKey(extension: string): string {
  const year = new Date().getUTCFullYear();
  return `${year}/${crypto.randomUUID()}.${extension}`;
}
