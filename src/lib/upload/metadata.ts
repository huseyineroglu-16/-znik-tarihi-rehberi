/**
 * Metadata/EXIF temizliği (spec §10.3 "Metadata temizliği", §10.7 "EXIF ve
 * Metadata Gizliliği", §10.6 "Metadata sanitize edilir").
 *
 * Sahiplik: upload-media-security uygulaması (backend-api).
 *
 * Görseller: sharp ile YENİDEN KODLAMA (re-encode) — EXIF/GPS, XMP, kamera
 * seri numarası gibi TÜM metadata düşer (sharp yalnızca withMetadata ile
 * korur; varsayılan davranış drop'tur). Re-encode aynı zamanda tam decode
 * gerektirdiğinden bozuk/truncate dosyalar burada da RED edilir (derinlik).
 * ICC renk profili kalite için korunur (hassas bilgi DEĞİLDİR).
 *
 * Ses: konteyner düzeyinde metadata etiketleri kaldırılır (kod çözme yok):
 *  - MP3: ID3v2 (baş) + ID3v1 (son) — başlık alanları XSS payloadı taşıyabilir
 *  - WAV: LIST/INFO chunk
 *  - M4A: udta/meta kutuları
 *  - AAC/ADTS: metadata konteyneri yoktur (no-op)
 */

import sharp from 'sharp';
import { ApiError } from '@/lib/api-security/safeError';

export interface SanitizeResult {
  /** Temizlenmiş içerik (yeni buffer — girdi değiştirilmez). */
  data: Uint8Array;
  /** Kaldırılan metadata kategorileri (audit özeti; değer İÇERMEZ). */
  stripped: string[];
}

// ─────────────────────────── Görsel ───────────────────────────

/**
 * Görsel metadata temizliği. EXIF (GPS dahil), XMP, IPTC ve yorumlar
 * re-encode ile kaldırılır. Bozuk dosya → ApiError (fail-closed).
 */
export async function sanitizeImage(data: Uint8Array): Promise<SanitizeResult> {
  let hadMetadata = false;
  try {
    const metadata = await sharp(data).metadata();
    hadMetadata = Boolean(
      metadata.exif || metadata.xmp || metadata.iptc || metadata.icc ||
        metadata.comments || metadata.tifftagPhotoshop,
    );
    // Tam decode + re-encode: tüm metadata düşer, ICC korunur.
    const output = await sharp(data)
      .keepIccProfile()
      .toBuffer();
    // Çıktı gerçekten decode edilebilir ve metadata'sız mı? (savunma derinliği)
    const verify = await sharp(output).metadata();
    if (verify.exif || verify.xmp || verify.iptc) {
      throw new Error('metadata still present after re-encode');
    }
    return {
      data: new Uint8Array(output),
      stripped: hadMetadata ? ['exif', 'gps', 'xmp', 'iptc'] : [],
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('INVALID_FILE', 'Dosya doğrulaması başarısız.', {
      details: { fields: [{ field: 'file', reason: 'görsel işlenemedi (bozuk içerik)' }] },
    });
  }
}

// ─────────────────────────── Ses ───────────────────────────

function fourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset]!,
    bytes[offset + 1]!,
    bytes[offset + 2]!,
    bytes[offset + 3]!,
  );
}

/** 'ID3' / 'TAG' gibi 3 karakterli işaretçileri güvenle kıyaslar. */
function ascii3(bytes: Uint8Array, offset: number, marker: string): boolean {
  return (
    bytes[offset] === marker.charCodeAt(0) &&
    bytes[offset + 1] === marker.charCodeAt(1) &&
    bytes[offset + 2] === marker.charCodeAt(2)
  );
}

/** MP3: ID3v2 (baş) ve ID3v1 (son) etiketlerini kaldırır. */
function stripId3(bytes: Uint8Array): { data: Uint8Array; stripped: string[] } {
  const stripped: string[] = [];
  let start = 0;
  // 'ID3' 3 karakterlik işaretçidir — fourCC (4 karakter) ile kıyaslanamaz.
  if (bytes.length >= 10 && ascii3(bytes, 0, 'ID3')) {
    const flags = bytes[5]!;
    const size =
      ((bytes[6]! & 0x7f) << 21) |
      ((bytes[7]! & 0x7f) << 14) |
      ((bytes[8]! & 0x7f) << 7) |
      (bytes[9]! & 0x7f);
    start = 10 + size + ((flags & 0x10) !== 0 ? 10 : 0);
    if (start > bytes.length) start = bytes.length; // bozuk boyut → tamamını at
    stripped.push('id3v2');
  }
  let end = bytes.length;
  if (end - start >= 128 && ascii3(bytes, end - 128, 'TAG')) {
    end -= 128;
    stripped.push('id3v1');
  }
  return { data: bytes.slice(start, end), stripped };
}

/** WAV: LIST (INFO metadata) chunk'ını kaldırır, RIFF boyutunu yeniden yazar. */
function stripWavInfo(bytes: Uint8Array): { data: Uint8Array; stripped: string[] } {
  if (bytes.length < 12) return { data: bytes, stripped: [] };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const keep: Array<[number, number]> = []; // [chunkStart, chunkEnd]
  let offset = 12;
  let stripped: string[] = [];
  while (offset + 8 <= bytes.length) {
    const chunkId = fourCC(bytes, offset);
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    if (dataStart + chunkSize > bytes.length) break; // bozuk — orijinal döner
    const paddedEnd = Math.min(bytes.length, dataStart + chunkSize + (chunkSize % 2));
    if (chunkId === 'LIST') {
      stripped = ['riff-list-info'];
    } else {
      keep.push([offset, paddedEnd]);
    }
    offset = paddedEnd;
  }
  if (stripped.length === 0) return { data: bytes, stripped: [] };
  const totalSize = keep.reduce((sum, [s, e]) => sum + (e - s), 0);
  const out = new Uint8Array(12 + totalSize);
  out.set(bytes.subarray(0, 12), 0); // 'RIFF' + yer tutucu boyut + 'WAVE'
  let cursor = 12;
  for (const [s, e] of keep) {
    out.set(bytes.subarray(s, e), cursor);
    cursor += e - s;
  }
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return { data: out, stripped };
}

/** M4A: üst düzey udta/meta/free/skip kutularını kaldırır. */
function stripMp4Metadata(bytes: Uint8Array): { data: Uint8Array; stripped: string[] } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const keep: Array<[number, number]> = [];
  let offset = 0;
  let stripped: string[] = [];
  while (offset + 8 <= bytes.length) {
    let size = view.getUint32(offset, false);
    const type = fourCC(bytes, offset + 4);
    let headerSize = 8;
    if (size === 1) {
      if (offset + 16 > bytes.length) return { data: bytes, stripped: [] };
      size = view.getUint32(offset + 12, false);
      headerSize = 16;
    } else if (size === 0) {
      size = bytes.length - offset;
    }
    if (size < headerSize || offset + size > bytes.length) {
      return { data: bytes, stripped: [] }; // bozuk kutu yapısı — dokunma
    }
    if (type === 'udta' || type === 'meta' || type === 'free' || type === 'skip') {
      stripped = ['mp4-udta-meta'];
    } else {
      keep.push([offset, offset + size]);
    }
    offset += size;
  }
  if (stripped.length === 0) return { data: bytes, stripped: [] };
  const totalSize = keep.reduce((sum, [s, e]) => sum + (e - s), 0);
  const out = new Uint8Array(totalSize);
  let cursor = 0;
  for (const [s, e] of keep) {
    out.set(bytes.subarray(s, e), cursor);
    cursor += e - s;
  }
  return { data: out, stripped };
}

/**
 * Ses metadata temizliği (§10.6). Kod çözme YOK — yalnızca etiket
 * konteynerleri kaldırılır; ses verisi bit-düzeyinde korunur.
 */
export function sanitizeAudio(data: Uint8Array, mime: string): SanitizeResult {
  switch (mime) {
    case 'audio/mpeg':
      return stripId3(data);
    case 'audio/wav':
      return stripWavInfo(data);
    case 'audio/mp4':
      return stripMp4Metadata(data);
    default:
      // ADTS AAC: metadata konteyneri yok
      return { data, stripped: [] };
  }
}

// ─────────────────────────── 3D Model ───────────────────────────

/**
 * GLB/GLTF metadata: EXIF benzeri hassas metadata YOKTUR; yapısal güvenlik
 * (URI/extension/texture whitelist) validate.ts + parse-model.ts'te
 * yapılmıştır. Ek işlem gerekmez — veri olduğu gibi döner.
 */
export function sanitizeModel(data: Uint8Array): SanitizeResult {
  return { data, stripped: [] };
}

/** Tür dağıtıcı — pipeline bu tek giriş noktasını çağırır. */
export function sanitizeByKind(
  kind: 'image' | 'poster' | 'audio' | 'model' | 'marker_icon',
  data: Uint8Array,
  mime: string,
): Promise<SanitizeResult> | SanitizeResult {
  if (kind === 'image' || kind === 'poster' || kind === 'marker_icon') {
    return sanitizeImage(data);
  }
  if (kind === 'audio') return sanitizeAudio(data, mime);
  return sanitizeModel(data);
}
