/**
 * Ses dosyası yapısal ayrıştırma — süre + bütünlük (spec §10.3 "Audio süre
 * limiti", "Bozuk dosya kontrolü"; §10.6).
 *
 * Sahiplik: upload-media-security uygulaması (backend-api). Yalnızca
 * validate.ts ve metadata.ts kullanır; başka modüller İÇE AKTARMAZ.
 *
 * Saf JS ayrıştırma — kod çözme (decode) YOK; yalnızca konteyner/frame
 * başlığı gezenlenir. Tüm sayısal okumalar sınırlı ve bounds-checked'tir.
 */

export interface AudioParseResult {
  /** Saniye cinsinden toplam süre (frame toplamından). */
  durationSec: number;
  /** Yapı geçerli mi (fmt/moov/mdat vb. zorunlu parçalar mevcut mu). */
  ok: boolean;
}

/** DataView üzerinde güvenli little/big-endian okuma yardımcıları. */
class Reader {
  readonly view: DataView;
  constructor(
    private readonly bytes: Uint8Array,
    readonly length: number,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  u8(offset: number): number {
    return this.bytes[offset]!;
  }
  u16le(offset: number): number {
    return this.view.getUint16(offset, true);
  }
  u32le(offset: number): number {
    return this.view.getUint32(offset, true);
  }
  u32be(offset: number): number {
    return this.view.getUint32(offset, false);
  }
  ascii(offset: number, length: number): string {
    let out = '';
    for (let i = 0; i < length; i++) out += String.fromCharCode(this.bytes[offset + i]!);
    return out;
  }
}

function fourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset]!,
    bytes[offset + 1]!,
    bytes[offset + 2]!,
    bytes[offset + 3]!,
  );
}

// ─────────────────────────── WAV (RIFF/WAVE) ───────────────────────────

export function parseWav(bytes: Uint8Array): AudioParseResult | null {
  if (bytes.length < 12) return null;
  if (fourCC(bytes, 0) !== 'RIFF' || fourCC(bytes, 8) !== 'WAVE') return null;
  const r = new Reader(bytes, bytes.length);

  let byteRate = 0;
  let dataBytes = 0;
  let sawFmt = false;
  let sawData = false;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunkId = fourCC(bytes, offset);
    const chunkSize = r.u32le(offset + 4);
    const dataOffset = offset + 8;
    if (dataOffset + chunkSize > bytes.length) return null; // bozuk chunk sınırı
    if (chunkId === 'fmt ') {
      if (chunkSize < 16) return null;
      const audioFormat = r.u16le(dataOffset);
      // PCM=1, IEEE float=3, A-law=6, μ-law=7, extensible=0xFFFE
      if (![1, 3, 6, 7, 0xfffe].includes(audioFormat)) return null;
      const channels = r.u16le(dataOffset + 2);
      const sampleRate = r.u32le(dataOffset + 4);
      byteRate = r.u32le(dataOffset + 8);
      if (channels < 1 || channels > 64) return null;
      if (sampleRate < 4000 || sampleRate > 192_000) return null;
      if (byteRate === 0) return null;
      sawFmt = true;
    } else if (chunkId === 'data') {
      dataBytes = chunkSize;
      sawData = true;
    }
    offset = dataOffset + chunkSize + (chunkSize % 2); // RIFF chunk'lar 2-byte hizalı
  }
  if (!sawFmt || !sawData || byteRate === 0) return null;
  return { durationSec: dataBytes / byteRate, ok: true };
}

// ─────────────────────────── MP3 (MPEG-1/2/2.5 Layer I/II/III) ───────────────────────────

const BITRATES_V1_L1 = [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448];
const BITRATES_V1_L2 = [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384];
const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2_L1 = [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256];
const BITRATES_V2_L23 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

const SAMPLE_RATES: Record<number, readonly number[]> = {
  3: [44100, 48000, 32000], // MPEG-1
  2: [22050, 24000, 16000], // MPEG-2
  0: [11025, 12000, 8000], // MPEG-2.5
};

interface MpegFrameInfo {
  frameLength: number;
  sampleRate: number;
  samplesPerFrame: number;
}

/** 4 baytlık MPEG frame header'ını ayrıştırır; geçersizse null. */
function parseMpegFrameHeader(r: Reader, offset: number): MpegFrameInfo | null {
  if (offset + 4 > r.length) return null;
  const b0 = r.u8(offset);
  const b1 = r.u8(offset + 1);
  const b2 = r.u8(offset + 2);
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null; // sync
  const versionBits = (b1 >> 3) & 0x03;
  const layerBits = (b1 >> 1) & 0x03;
  if (versionBits === 0x01) return null; // reserved version
  if (layerBits === 0x00) return null; // reserved layer
  const bitrateIndex = (b2 >> 4) & 0x0f;
  const sampleRateIndex = (b2 >> 2) & 0x03;
  const padding = (b2 >> 1) & 0x01;
  if (bitrateIndex === 0 || bitrateIndex === 0x0f) return null; // free/bad
  if (sampleRateIndex === 0x03) return null; // reserved

  const sampleRate = SAMPLE_RATES[versionBits]![sampleRateIndex]!;

  let bitrateKbps: number;
  if (versionBits === 3) {
    // MPEG-1
    bitrateKbps =
      layerBits === 0x03
        ? BITRATES_V1_L1[bitrateIndex]!
        : layerBits === 0x02
          ? BITRATES_V1_L2[bitrateIndex]!
          : BITRATES_V1_L3[bitrateIndex]!;
  } else {
    // MPEG-2 / MPEG-2.5
    bitrateKbps =
      layerBits === 0x03 ? BITRATES_V2_L1[bitrateIndex]! : BITRATES_V2_L23[bitrateIndex]!;
  }
  const bitrateBps = bitrateKbps * 1000;

  let frameLength: number;
  let samplesPerFrame: number;
  if (layerBits === 0x03) {
    // Layer I
    frameLength = (4 * Math.floor((12 * bitrateBps) / sampleRate) + padding * 4) | 0;
    samplesPerFrame = 384;
  } else if (layerBits === 0x02) {
    // Layer II
    frameLength = Math.floor((144 * bitrateBps) / sampleRate) + padding;
    samplesPerFrame = 1152;
  } else {
    // Layer III
    const coefficient = versionBits === 3 ? 144 : 72;
    frameLength = Math.floor((coefficient * bitrateBps) / sampleRate) + padding;
    samplesPerFrame = versionBits === 3 ? 1152 : 576;
  }
  if (frameLength < 4) return null;
  return { frameLength, sampleRate, samplesPerFrame };
}

/** ID3v2 başlığının toplam boyutunu döner; ID3v2 yoksa 0. */
function id3v2Size(bytes: Uint8Array): number {
  if (bytes.length < 10) return 0;
  // 'ID3' 3 karakterlik işaretçidir — fourCC (4 karakter) ile KIYASLANAMAZ.
  if (String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!) !== 'ID3') return 0;
  const flags = bytes[5]!;
  // synchsafe integer: her bayt yalnızca 7 bit
  const size =
    ((bytes[6]! & 0x7f) << 21) |
    ((bytes[7]! & 0x7f) << 14) |
    ((bytes[8]! & 0x7f) << 7) |
    (bytes[9]! & 0x7f);
  const footer = (flags & 0x10) !== 0 ? 10 : 0;
  return 10 + size + footer;
}

/** ID3v1 (128 baytlık 'TAG' bloğu) işaretçisi — 3 karakterlik kıyaslama. */
function hasId3v1Tag(bytes: Uint8Array, offset: number): boolean {
  return (
    offset >= 0 &&
    offset + 3 <= bytes.length &&
    String.fromCharCode(bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!) === 'TAG'
  );
}

export function parseMp3(bytes: Uint8Array): AudioParseResult | null {
  const r = new Reader(bytes, bytes.length);
  let offset = id3v2Size(bytes);
  // ID3v2 yoksa ilk baytlar frame sync olmalı (sniff zaten baktı).
  let durationSec = 0;
  let frames = 0;
  const end = bytes.length;
  // Sondaki ID3v1 (128 bayt 'TAG') toleransı
  const effectiveEnd =
    end >= 128 && hasId3v1Tag(bytes, end - 128) ? end - 128 : end;

  while (offset < effectiveEnd) {
    const info = parseMpegFrameHeader(r, offset);
    if (!info) {
      // Frame header değil → kalan bölge tamamen sıfır dolgusu mu?
      let allZero = true;
      for (let i = offset; i < effectiveEnd; i++) {
        if (bytes[i] !== 0) {
          allZero = false;
          break;
        }
      }
      if (allZero) break; // yaygın zero-padding — tolere
      return null; // bozuk yapı
    }
    durationSec += info.samplesPerFrame / info.sampleRate;
    frames += 1;
    offset += info.frameLength;
    if (frames > 2_000_000) return null; // güvenlik: aşırı frame sayısı
  }
  if (frames === 0) return null;
  return { durationSec, ok: true };
}

// ─────────────────────────── M4A (ISO-BMFF / MP4) ───────────────────────────

interface Mp4Box {
  type: string;
  start: number;
  size: number;
}

/** Belirtilen aralıkta üst-düzey kutuları gezer (sınırlı derinlik). */
function walkBoxes(bytes: Uint8Array, start: number, end: number): Mp4Box[] | null {
  const boxes: Mp4Box[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    const r = new Reader(bytes, bytes.length);
    let size = r.u32be(offset);
    const type = fourCC(bytes, offset + 4);
    let headerSize = 8;
    if (size === 1) {
      // 64-bit largesize
      if (offset + 16 > end) return null;
      const hi = r.u32be(offset + 8);
      const lo = r.u32be(offset + 12);
      if (hi !== 0) return null; // 2^32 üstü — reddet
      size = lo;
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset; // kutu dosya sonuna kadar
    }
    if (size < headerSize || offset + size > end) return null;
    boxes.push({ type, start: offset, size });
    offset += size;
  }
  return offset === end ? boxes : null;
}

export function parseM4a(bytes: Uint8Array): AudioParseResult | null {
  const boxes = walkBoxes(bytes, 0, bytes.length);
  if (!boxes) return null;
  const ftyp = boxes.find((b) => b.type === 'ftyp');
  const moov = boxes.find((b) => b.type === 'moov');
  const mdat = boxes.find((b) => b.type === 'mdat');
  if (!ftyp || !moov || !mdat) return null;

  // ftyp major brand M4A olmalı (M4A / M4B / M4P ailesi)
  if (bytes.length < ftyp.start + 12) return null;
  const brand = fourCC(bytes, ftyp.start + 8);
  if (!brand.startsWith('M4A')) return null;

  // moov → mvhd (duration/timescale)
  const moovChildren = walkBoxes(bytes, moov.start + 8, moov.start + moov.size);
  if (!moovChildren) return null;
  const mvhd = moovChildren.find((b) => b.type === 'mvhd');
  if (!mvhd || mvhd.size < 9 || mvhd.start + 9 > bytes.length) return null;
  const r = new Reader(bytes, bytes.length);
  const version = r.u8(mvhd.start + 8);
  let timescale: number;
  let duration: number;
  if (version === 1) {
    if (mvhd.size < 40 || mvhd.start + 40 > bytes.length) return null;
    timescale = r.u32be(mvhd.start + 28);
    duration = Number(r.view.getBigUint64(mvhd.start + 32, false));
  } else {
    if (mvhd.size < 28 || mvhd.start + 28 > bytes.length) return null;
    timescale = r.u32be(mvhd.start + 20);
    duration = r.u32be(mvhd.start + 24);
  }
  if (!Number.isFinite(timescale) || timescale === 0) return null;
  if (!Number.isFinite(duration) || duration < 0) return null;
  return { durationSec: duration / timescale, ok: true };
}

// ─────────────────────────── AAC (ADTS) ───────────────────────────

const AAC_SAMPLE_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025,
  8000, 7350,
];

export function parseAacAdts(bytes: Uint8Array): AudioParseResult | null {
  const r = new Reader(bytes, bytes.length);
  let offset = 0;
  let durationSec = 0;
  let frames = 0;
  while (offset + 7 <= bytes.length) {
    const b0 = r.u8(offset);
    const b1 = r.u8(offset + 1);
    // 12-bit syncword + layer=00 (ADTS)
    if (b0 !== 0xff || (b1 & 0xf6) !== 0xf0) return null;
    const protectionAbsent = b1 & 0x01;
    const b3 = r.u8(offset + 3);
    const b4 = r.u8(offset + 4);
    const b5 = r.u8(offset + 5);
    const samplingIndex = (r.u8(offset + 2) >> 2) & 0x0f;
    if (samplingIndex >= AAC_SAMPLE_RATES.length) return null; // reserved
    const sampleRate = AAC_SAMPLE_RATES[samplingIndex]!;
    const frameLength =
      ((b3 & 0x03) << 11) | (b4 << 3) | ((b5 >> 5) & 0x07);
    const minHeaderSize = protectionAbsent ? 7 : 9;
    if (frameLength < minHeaderSize || offset + frameLength > bytes.length) return null;
    durationSec += 1024 / sampleRate;
    frames += 1;
    // ISO/IEC 13818-7: aac_frame_length CRC baytlarını (varsa) zaten içerir.
    offset += frameLength;
    if (frames > 2_000_000) return null;
  }
  if (frames === 0) return null;
  // Kalan < 7 bayt tolerans edilir (kesik frame değil, kutu dolgusu)
  return { durationSec, ok: true };
}

/**
 * MIME'e göre uygun ayrıştırıcıyı çalıştırır.
 * @returns null — yapı tanınmadı/bozuk; AudioParseResult — geçerli.
 */
export function parseAudioByMime(bytes: Uint8Array, mime: string): AudioParseResult | null {
  switch (mime) {
    case 'audio/wav':
      return parseWav(bytes);
    case 'audio/mpeg':
      return parseMp3(bytes);
    case 'audio/mp4':
      return parseM4a(bytes);
    case 'audio/aac':
      return parseAacAdts(bytes);
    default:
      return null;
  }
}
