/**
 * TEK kanonik upload doğrulama yolu (spec §10.3 — ZORUNLU kontroller;
 * upload-media-security politikasının uygulaması, backend-api).
 *
 * Fail-closed sıra (skill: upload-media-security):
 *  1. uzantı whitelist (tür bazlı)
 *  2. boyut limiti (tür bazlı)
 *  3. magic bytes ile tür tespiti → MIME whitelist
 *  4. magic ↔ uzantı UYUMU (mismatch = spoofing → RED)
 *  5. tür bazlı derin doğrulama:
 *     - görsel: sharp ile format/boyut/bozukluk (EXIF temizliği metadata.ts'te)
 *     - ses: süre + konteyner bütünlüğü (parse-audio.ts)
 *     - model: GLB/GLTF parse + polygon/texture/extension/URI kontrolleri
 *
 * Hatalar kanonik ApiError zarfıyla fırlatılır (safeError.ts) — mesajlar
 * generic'tir, iç detay sızmaz. SVG, çalıştırılabilir içerik ve HTML
 * whitelist'e hiç girmediği için YASAKlanır (default deny).
 */

import sharp from 'sharp';
import { ApiError } from '@/lib/api-security/safeError';
import {
  getImageDimensionLimits,
  getMarkerIconDimensionLimits,
  getUploadLimits,
  getMaxAudioDurationSec,
  type UploadKind,
} from './config';
import type { DimensionLimits } from './config';
import { parseAudioByMime } from './parse-audio';
import { parseGlb, parseGltf } from './parse-model';

export interface ValidatedUpload {
  /** Magic bytes ile doğrulanmış kanonik MIME. */
  mime: string;
  /** Whitelist'ten geçmiş uzantı (küçük harf). */
  extension: string;
  sizeBytes: number;
  /** Görseller: piksel genişlik/yükseklik. */
  width?: number;
  height?: number;
  /** Ses: saniye cinsinden süre (server-side ölçülmüş). */
  durationSec?: number;
  /** 3D model: tahmini üçgen sayısı. */
  triangleCount?: number;
  /** 3D model: texture sayısı. */
  textureCount?: number;
}

function invalidFile(reason: string, field = 'file'): never {
  throw new ApiError('INVALID_FILE', 'Dosya doğrulaması başarısız.', {
    details: { fields: [{ field, reason }] },
  });
}

// ─────────────────────────── Magic bytes tespiti ───────────────────────────

function startsWithAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

/**
 * Yalnızca magic bytes'a dayalı tür tespiti (beyan edilen MIME'a GÜVENİLMEZ,
 * §10.3). Tanınmayan içerik → null → RED.
 */
export function sniffMime(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  const b0 = bytes[0]!;
  const b1 = bytes[1]!;
  const b2 = bytes[2]!;

  // JPEG: FF D8 FF
  if (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) return 'image/jpeg';

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // RIFF konteynerleri: WebP / WAV
  if (startsWithAscii(bytes, 0, 'RIFF') && startsWithAscii(bytes, 8, 'WEBP')) {
    return 'image/webp';
  }
  if (startsWithAscii(bytes, 0, 'RIFF') && startsWithAscii(bytes, 8, 'WAVE')) {
    return 'audio/wav';
  }

  // ISO-BMFF (ftyp at offset 4): marka ile ayrıştır
  if (startsWithAscii(bytes, 4, 'ftyp')) {
    const brand = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!);
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (brand.startsWith('M4A')) return 'audio/mp4';
    return null; // diğer MP4/HEIC markaları whitelist dışı
  }

  // MP3: ID3 başlığı veya MPEG frame sync (layer != 00)
  if (startsWithAscii(bytes, 0, 'ID3')) return 'audio/mpeg';
  if (b0 === 0xff && (b1 & 0xe0) === 0xe0) {
    const versionBits = (b1 >> 3) & 0x03;
    const layerBits = (b1 >> 1) & 0x03;
    if (versionBits !== 0x01 && layerBits !== 0x00) return 'audio/mpeg';
    // layer == 00 → ADTS AAC adayı
    if ((b1 & 0xf6) === 0xf0) return 'audio/aac';
  }

  // GLB: 'glTF' magic
  if (startsWithAscii(bytes, 0, 'glTF')) return 'model/gltf-binary';

  // GLTF: JSON belgesi (tam doğrulama parse-model.ts'te)
  const firstNonWs = bytes.findIndex((b) => b !== 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d);
  if (firstNonWs >= 0 && bytes[firstNonWs] === 0x7b /* '{' */) {
    return 'model/gltf+json';
  }

  return null;
}

// ─────────────────────────── Uzantı çıkarma ───────────────────────────

/** Orijinal dosya adından güvenli uzantı çıkarır (yalnızca whitelist kontrolü için). */
export function extractExtension(filename: string): string | null {
  const dot = filename.lastIndexOf('.');
  if (dot <= 0 || dot === filename.length - 1) return null;
  const ext = filename.slice(dot + 1).toLowerCase();
  if (ext.length > 10 || !/^[a-z0-9]+$/.test(ext)) return null;
  return ext;
}

// ─────────────────────────── Tür bazlı derin doğrulama ───────────────────────────

const SHARP_FORMAT_TO_MIME: Record<string, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};

async function validateImage(
  data: Uint8Array,
  mime: string,
  dimensionLimits?: DimensionLimits,
): Promise<Pick<ValidatedUpload, 'width' | 'height'>> {
  const limits = dimensionLimits ?? getImageDimensionLimits();
  let width: number | undefined;
  let height: number | undefined;
  try {
    const metadata = await sharp(data).metadata();
    const detectedMime = metadata.format ? SHARP_FORMAT_TO_MIME[metadata.format] : undefined;
    if (!detectedMime || detectedMime !== mime) {
      invalidFile('dosya içeriği uzantıyla uyuşmuyor');
    }
    width = metadata.width;
    height = metadata.height;
    if (metadata.pages && metadata.pages > 1) {
      invalidFile('animasyonlu görseller desteklenmiyor');
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    // sharp decode hatası → bozuk dosya
    invalidFile('görsel dosyası okunamadı (bozuk içerik)');
  }
  if (
    width === undefined || height === undefined ||
    width < limits.minWidth || width > limits.maxWidth ||
    height < limits.minHeight || height > limits.maxHeight
  ) {
    invalidFile('görsel boyutları izin verilen aralıkta değil');
  }
  return { width, height };
}

function validateAudio(data: Uint8Array, mime: string): Pick<ValidatedUpload, 'durationSec'> {
  const parsed = parseAudioByMime(data, mime);
  if (!parsed || !parsed.ok || !Number.isFinite(parsed.durationSec)) {
    invalidFile('ses dosyası yapısı geçersiz veya bozuk');
  }
  const maxDuration = getMaxAudioDurationSec();
  if (parsed.durationSec <= 0 || parsed.durationSec > maxDuration) {
    invalidFile('ses süresi izin verilen sınırın dışında');
  }
  return { durationSec: Math.round(parsed.durationSec) };
}

function validateModel(
  data: Uint8Array,
  mime: string,
): Pick<ValidatedUpload, 'triangleCount' | 'textureCount'> {
  const outcome = mime === 'model/gltf-binary' ? parseGlb(data) : parseGltf(data);
  if (!outcome.ok) {
    // Neden kategorize edilir ama mesaj GENERIC kalır (§8.2)
    invalidFile('3D model yapısı geçersiz veya limitleri aşıyor');
  }
  return {
    triangleCount: outcome.result.triangleCount,
    textureCount: outcome.result.textureCount,
  };
}

// ─────────────────────────── Giriş noktası ───────────────────────────

/**
 * Kanonik dosya doğrulaması. Tüm upload yolları BURADAN geçer.
 * @throws ApiError (INVALID_FILE / PAYLOAD_TOO_LARGE) — güvenli zarf.
 */
export async function validateUpload(input: {
  kind: UploadKind;
  data: Uint8Array;
  originalFilename: string;
}): Promise<ValidatedUpload> {
  const { kind, data, originalFilename } = input;
  const limits = getUploadLimits()[kind];

  // 1) Uzantı whitelist
  const extension = extractExtension(originalFilename);
  if (!extension || !limits.extensions.has(extension)) {
    invalidFile('izin verilmeyen dosya uzantısı');
  }

  // 2) Boyut limiti
  if (data.length === 0) invalidFile('boş dosya');
  if (data.length > limits.maxBytes) {
    const limitLabel =
      limits.maxBytes < 1024 * 1024
        ? `${Math.floor(limits.maxBytes / 1024)} KB`
        : `${Math.floor(limits.maxBytes / (1024 * 1024))} MB`;
    throw new ApiError('PAYLOAD_TOO_LARGE', 'Dosya boyutu limiti aşıldı.', {
      details: { fields: [{ field: 'file', reason: `maksimum ${limitLabel}` }] },
    });
  }

  // 3) Magic bytes → MIME whitelist
  const sniffed = sniffMime(data);
  if (!sniffed || !limits.mimes.has(sniffed)) {
    invalidFile('dosya içeriği doğrulanamadı (izin verilmeyen tür)');
  }

  // 4) Magic ↔ uzantı uyumu (MIME spoofing / mismatch → RED)
  const expectedMime = limits.extensionMime[extension];
  if (!expectedMime || expectedMime !== sniffed) {
    invalidFile('dosya içeriği uzantıyla uyuşmuyor');
  }

  // 5) Tür bazlı derin doğrulama
  let extra: Pick<ValidatedUpload, 'width' | 'height' | 'durationSec' | 'triangleCount' | 'textureCount'> = {};
  if (kind === 'image' || kind === 'poster') {
    extra = await validateImage(data, sniffed);
  } else if (kind === 'marker_icon') {
    extra = await validateImage(data, sniffed, getMarkerIconDimensionLimits());
  } else if (kind === 'audio') {
    extra = validateAudio(data, sniffed);
  } else {
    extra = validateModel(data, sniffed);
  }

  return {
    mime: sniffed,
    extension,
    sizeBytes: data.length,
    ...extra,
  };
}
