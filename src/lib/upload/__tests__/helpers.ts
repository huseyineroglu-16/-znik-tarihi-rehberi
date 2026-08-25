/**
 * Upload hattı test yardımcıları — YALNIZCA test (üretim kodu kullanmaz).
 *
 * Mock storage ve mock malware servisi görev gereği burada tanımlanır;
 * kanonik fabrikalar (getUploadStorage/getMalwareScanner) test override
 * uçlarıyla DEĞİŞTİRİLİR — ikinci implementasyon YARATILMAZ (AGENTS.md §4).
 */

import sharp from 'sharp';
import {
  generateStorageKey,
  type StoredObject,
  type PromotedObject,
  type UploadStorage,
} from '../storage';
import type {
  MalwareScanOutcome,
  MalwareScanResult,
  MalwareScanner,
} from '../malware-scan';

// ─────────────────────────── Mock storage ───────────────────────────

/** Bellek-içi storage — karantina dosyalarını ve promote/silme işlemlerini kaydeder. */
export class MemoryStorage implements UploadStorage {
  readonly files = new Map<string, { data: Uint8Array; contentType: string }>();
  readonly promoted: string[] = [];
  readonly deleted: string[] = [];
  readonly revoked: string[] = [];
  private readonly publicKeys = new Set<string>();

  async putQuarantine(
    data: Uint8Array,
    options: { contentType: string; extension: string },
  ): Promise<StoredObject> {
    const key = generateStorageKey(options.extension);
    this.files.set(key, { data: new Uint8Array(data), contentType: options.contentType });
    return { key, sizeBytes: data.length, contentType: options.contentType };
  }

  async promoteToPublic(
    key: string,
    options: { contentType: string },
  ): Promise<PromotedObject> {
    if (!this.files.has(key)) {
      throw new Error(`quarantine object not found: ${key}`);
    }
    this.promoted.push(key);
    this.publicKeys.add(key);
    return { key, url: this.publicUrlForKey(key) };
  }

  async deleteQuarantine(key: string): Promise<void> {
    this.deleted.push(key);
    this.files.delete(key);
  }

  async deletePublic(key: string): Promise<void> {
    this.revoked.push(key);
    this.publicKeys.delete(key);
  }

  async readPublic(key: string): Promise<Uint8Array | null> {
    // Yalnızca promote edilmiş (public alana kopyalanmış) anahtarlar okunur —
    // karantina alanı bu yoldan ASLA servis edilemez.
    if (!this.publicKeys.has(key)) return null;
    const entry = this.files.get(key);
    return entry ? new Uint8Array(entry.data) : null;
  }

  publicUrlForKey(key: string): string {
    return `https://cdn.example.test/media/${key}`;
  }
}

// ─────────────────────────── Mock malware servisi ───────────────────────────

/** Sabit sonuç dönen mock scanner (CLEAN/INFECTED/ERROR senaryoları). */
export function makeScanner(status: MalwareScanOutcome): MalwareScanner {
  return {
    name: `test:${status}`,
    async scan(): Promise<MalwareScanResult> {
      return { status, scanner: `test:${status}` };
    },
  };
}

// ─────────────────────────── Test dosyası üreticileri ───────────────────────────

function ascii(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}

const textEncoder = new TextEncoder();

/** Geçerli minimal GLB (binary glTF 2.0) — opsiyonel BIN chunk ile.
 * GLB konteyneri little-endian'dır (glTF 2.0 spec). */
export function buildGlb(json: object, bin?: Uint8Array): Uint8Array {
  const jsonBytes = textEncoder.encode(JSON.stringify(json));
  const total = 12 + 8 + jsonBytes.length + (bin ? 8 + bin.length : 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true); // 'glTF' (LE)
  view.setUint32(4, 2, true); // version (LE)
  view.setUint32(8, total, true); // total length (LE)
  view.setUint32(12, jsonBytes.length, true); // (LE)
  view.setUint32(16, 0x4e4f534a, true); // 'JSON' (LE)
  out.set(jsonBytes, 20);
  if (bin) {
    const offset = 20 + jsonBytes.length;
    view.setUint32(offset, bin.length, true); // (LE)
    view.setUint32(offset + 4, 0x004e4942, true); // 'BIN\0' (LE)
    out.set(bin, offset + 8);
  }
  return out;
}

/** Geçerli minimal WAV (PCM 8-bit mono) — deterministik süre. */
export function buildWav(durationSec = 1, sampleRate = 8000): Uint8Array {
  const dataBytes = Math.floor(durationSec * sampleRate);
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer);
  out.set(ascii('RIFF'), 0);
  view.setUint32(4, 36 + dataBytes, true);
  out.set(ascii('WAVE'), 8);
  out.set(ascii('fmt '), 12);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true); // byteRate (8-bit mono → sampleRate)
  view.setUint16(32, 1, true); // blockAlign
  view.setUint16(34, 8, true); // bitsPerSample
  out.set(ascii('data'), 36);
  view.setUint32(40, dataBytes, true);
  return out;
}

/** Düz JPEG (EXIF yok). */
export async function buildJpeg(width = 100, height = 100): Promise<Uint8Array> {
  const buffer = await sharp({
    create: { width, height, channels: 3, background: '#336699' },
  })
    .jpeg()
    .toBuffer();
  return new Uint8Array(buffer);
}

/** EXIF GPS verisi TAŞIYAN JPEG (§10.7 EXIF/GPS temizlik testi).
 * sharp'ta GPS IFD'si IFD3'tür (Exif standardı: IFD0/GPS=IFD3). */
export async function buildJpegWithExifGps(): Promise<Uint8Array> {
  const buffer = await sharp({
    create: { width: 60, height: 60, channels: 3, background: '#996633' },
  })
    .withExif({
      IFD0: { Copyright: 'iznik-test' },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '40/1,26/1,0/1',
        GPSLongitudeRef: 'E',
        GPSLongitude: '29/1,43/1,0/1',
      },
    })
    .jpeg()
    .toBuffer();
  return new Uint8Array(buffer);
}

/**
 * ID3v2.3 TIT2 başlığı (verilen metinle) + geçerli MPEG-1 Layer III
 * frame'leri içeren MP3 (§10.6 ses metadata XSS testi).
 */
export function buildMp3WithId3(tagText: string, frameCount = 3): Uint8Array {
  // Frame: 'TIT2' + payload size (32-bit BE) + flags + encoding + text
  const payload = new Uint8Array(1 + tagText.length);
  payload[0] = 0x00; // ISO-8859-1 encoding
  for (let i = 0; i < tagText.length; i++) payload[1 + i] = tagText.charCodeAt(i) & 0xff;

  const frame = new Uint8Array(10 + payload.length);
  frame.set(ascii('TIT2'), 0);
  new DataView(frame.buffer).setUint32(4, payload.length, false);
  frame.set(payload, 10);

  // ID3v2 header: 'ID3' + v2.3 + flags + synchsafe tag size
  const header = new Uint8Array(10);
  header.set(ascii('ID3'), 0);
  header[3] = 0x03;
  header[6] = (frame.length >> 21) & 0x7f;
  header[7] = (frame.length >> 14) & 0x7f;
  header[8] = (frame.length >> 7) & 0x7f;
  header[9] = frame.length & 0x7f;

  // MPEG-1 Layer III, 128 kbps, 44100 Hz → frameLength 417
  const frameLength = 417;
  const mpeg = new Uint8Array(frameCount * frameLength);
  for (let f = 0; f < frameCount; f++) {
    const offset = f * frameLength;
    mpeg[offset] = 0xff;
    mpeg[offset + 1] = 0xfb;
    mpeg[offset + 2] = 0x90;
    mpeg[offset + 3] = 0x00;
  }

  const out = new Uint8Array(header.length + frame.length + mpeg.length);
  out.set(header, 0);
  out.set(frame, header.length);
  out.set(mpeg, header.length + frame.length);
  return out;
}

/** Test dosyası (File) — Node 20+ global File. */
export function toFile(data: Uint8Array, filename: string, type: string): File {
  return new File([new Uint8Array(data)], filename, { type });
}
