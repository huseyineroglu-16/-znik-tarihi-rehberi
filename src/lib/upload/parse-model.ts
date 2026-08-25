/**
 * GLB/GLTF yapısal doğrulama (spec §10.3 "3D model polygon/texture limitleri",
 * §10.5 "GLB/GLTF parse işlemi güvenli library ile yapılır", "Model içinde
 * script/external URI beklenmedik şekilde çalıştırılmaz", "Texture'lar
 * güvenli image türlerinde olmalıdır").
 *
 * Sahiplik: upload-media-security uygulaması (backend-api). Yalnızca
 * validate.ts kullanır.
 *
 * Güvenlik notu: JSON.parse KULLANILIR — eval/dynamic execution YASAK
 * (AGENTS.md §7). JSON "prototype pollution" karşıtı: sonuç yalnızca okunur,
 * hiçbir alan Object.prototype'a yazılmaz.
 */

import { getModelStructuralLimits } from './config';

export interface ModelParseResult {
  /** Tahmini üçgen sayısı (index accessor toplamı / 3). */
  triangleCount: number;
  /** Texture sayısı. */
  textureCount: number;
  /** JSON chunk bayt cinsinden boyutu. */
  jsonBytes: number;
}

/** Güvenli ret nedenleri — çağıran generic hata zarfına çevirir. */
export type ModelRejectReason =
  | 'BAD_HEADER'
  | 'BAD_LENGTH'
  | 'BAD_CHUNKS'
  | 'BAD_JSON'
  | 'BAD_ASSET'
  | 'EXTERNAL_URI'
  | 'BAD_TEXTURE_MIME'
  | 'EXTENSION_NOT_ALLOWED'
  | 'JSON_TOO_LARGE'
  | 'TOO_MANY_TRIANGLES'
  | 'TOO_MANY_TEXTURES';

export type ModelParseOutcome =
  | { ok: true; result: ModelParseResult }
  | { ok: false; reason: ModelRejectReason };

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_TYPE_JSON = 0x4e4f534a; // 'JSON'
const CHUNK_TYPE_BIN = 0x004e4942; // 'BIN\0'

/** glTF texture mime whitelist (§10.5 — güvenli image türleri). */
const TEXTURE_MIME_WHITELIST: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
]);

/** Embedded data:image URI'leri SVG/script taşıyamayan türlere sınırlar. */
const DATA_IMAGE_MIME_WHITELIST: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
]);

function startsWithAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

interface GltfJson {
  asset?: { version?: unknown };
  buffers?: unknown[];
  bufferViews?: unknown[];
  images?: unknown[];
  textures?: unknown[];
  accessors?: unknown[];
  extensionsUsed?: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

interface ParsedDataUri {
  mime: string;
  bytes: Uint8Array;
}

/** Strict base64 data URI decoder. External/network URIs are never accepted. */
function parseDataUri(uri: unknown): ParsedDataUri | null {
  if (typeof uri !== 'string' || uri.length === 0 || uri.length > 64 * 1024 * 1024) {
    return null;
  }
  const match =
    /^data:([a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(uri);
  if (!match) return null;
  const payload = match[2]!.replace(/\s/g, '');
  if (
    payload.length === 0 ||
    payload.length % 4 === 1 ||
    !/^(?:[a-z0-9+/]{4})*(?:[a-z0-9+/]{2}==|[a-z0-9+/]{3}=)?$/i.test(payload)
  ) {
    return null;
  }
  const decoded = Buffer.from(payload, 'base64');
  return { mime: match[1]!.toLowerCase(), bytes: new Uint8Array(decoded) };
}

/** URI politikası: yalnızca data: URI kabul — dış kaynak RED (§10.5). */
function uriIsAllowed(uri: unknown): boolean {
  const parsed = parseDataUri(uri);
  return parsed !== null &&
    (!parsed.mime.startsWith('image/') || DATA_IMAGE_MIME_WHITELIST.has(parsed.mime));
}

function isPng(bytes: Uint8Array): boolean {
  if (
    bytes.length < 8 ||
    bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47 ||
    bytes[4] !== 0x0d || bytes[5] !== 0x0a || bytes[6] !== 0x1a || bytes[7] !== 0x0a
  ) return false;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let sawHeader = false;
  let sawData = false;
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) return false;
    const length = view.getUint32(offset, false);
    const dataEnd = offset + 12 + length;
    if (dataEnd > bytes.length) return false;
    const type = String.fromCharCode(
      bytes[offset + 4]!, bytes[offset + 5]!, bytes[offset + 6]!, bytes[offset + 7]!,
    );
    if (type === 'IHDR') {
      if (sawHeader || offset !== 8 || length !== 13) return false;
      sawHeader = true;
    } else if (type === 'IDAT') {
      sawData = true;
    } else if (type === 'IEND') {
      if (!sawHeader || !sawData || length !== 0) return false;
      return dataEnd === bytes.length;
    }
    offset = dataEnd;
  }
  return false;
}

function isJpeg(bytes: Uint8Array): boolean {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let offset = 2;
  let sawFrame = false;
  let sawScan = false;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) return false;
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset >= bytes.length) return false;
    const marker = bytes[offset++]!;
    if (marker === 0xd9) return sawFrame && sawScan && offset === bytes.length;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      continue;
    }
    if (offset + 2 > bytes.length) return false;
    const segmentLength = (bytes[offset]! << 8) | bytes[offset + 1]!;
    if (segmentLength < 2 || offset + segmentLength > bytes.length) return false;
    const isFrame =
      marker >= 0xc0 && marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) sawFrame = true;
    offset += segmentLength;
    if (marker !== 0xda) continue;
    sawScan = true;
    // Entropy-coded data: FF 00 is an escaped byte; any other FF starts a
    // marker which the outer loop must process (including the final EOI).
    while (offset < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      if (offset + 1 >= bytes.length) return false;
      if (bytes[offset + 1] === 0x00) {
        offset += 2;
        continue;
      }
      break;
    }
  }
  return false;
}

function isWebp(bytes: Uint8Array): boolean {
  if (
    bytes.length < 20 ||
    !startsWithAscii(bytes, 0, 'RIFF') ||
    !startsWithAscii(bytes, 8, 'WEBP')
  ) {
    return false;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) + 8 !== bytes.length) return false;
  let offset = 12;
  let sawImageChunk = false;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) return false;
    const length = view.getUint32(offset + 4, true);
    const end = offset + 8 + length + (length & 1);
    if (end > bytes.length) return false;
    const type = String.fromCharCode(
      bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!,
    );
    if (type === 'VP8 ' || type === 'VP8L' || type === 'VP8X') sawImageChunk = true;
    offset = end;
  }
  return sawImageChunk && offset === bytes.length;
}

function isAvif(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  let sawFtyp = false;
  let sawAvifBrand = false;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) return false;
    const size = view.getUint32(offset, false);
    if (size < 8 || offset + size > bytes.length) return false;
    const type = String.fromCharCode(
      bytes[offset + 4]!, bytes[offset + 5]!, bytes[offset + 6]!, bytes[offset + 7]!,
    );
    if (type === 'ftyp') {
      if (sawFtyp || size < 16) return false;
      sawFtyp = true;
      for (let brandOffset = offset + 8; brandOffset + 4 <= offset + size; brandOffset += 4) {
        const brand = String.fromCharCode(
          bytes[brandOffset]!, bytes[brandOffset + 1]!,
          bytes[brandOffset + 2]!, bytes[brandOffset + 3]!,
        );
        if (brand === 'avif' || brand === 'avis') sawAvifBrand = true;
      }
    }
    offset += size;
  }
  return sawFtyp && sawAvifBrand && offset === bytes.length;
}

function embeddedMime(bytes: Uint8Array): string | null {
  if (isJpeg(bytes)) return 'image/jpeg';
  if (isPng(bytes)) return 'image/png';
  if (isWebp(bytes)) return 'image/webp';
  if (isAvif(bytes)) return 'image/avif';
  return null;
}

function validImageBytes(bytes: Uint8Array, declaredMime: string): boolean {
  return embeddedMime(bytes) === declaredMime.toLowerCase();
}

function integerField(value: unknown, defaultValue: number): number | null {
  if (value === undefined) return defaultValue;
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function imageBufferViewBytes(
  doc: GltfJson,
  image: Record<string, unknown>,
  buffers: readonly (Uint8Array | null)[],
): Uint8Array | null {
  if (!Array.isArray(doc.bufferViews) || typeof image.bufferView !== 'number') return null;
  if (!Number.isSafeInteger(image.bufferView) || image.bufferView < 0) return null;
  const rawView = doc.bufferViews[image.bufferView];
  if (!isPlainObject(rawView)) return null;
  const bufferIndex = integerField(rawView.buffer, 0);
  const byteOffset = integerField(rawView.byteOffset, 0);
  const byteLength = integerField(rawView.byteLength, -1);
  if (bufferIndex === null || byteOffset === null || byteLength === null || byteLength < 0) {
    return null;
  }
  const buffer = buffers[bufferIndex];
  if (!buffer || byteOffset + byteLength > buffer.length) return null;
  return buffer.subarray(byteOffset, byteOffset + byteLength);
}

/** glTF JSON belgesinin yapısal güvenlik kontrolleri (GLB + GLTF ortak). */
function validateGltfJson(
  doc: GltfJson,
  jsonBytes: number,
  isGlb: boolean,
  glbBin: Uint8Array | null = null,
): ModelParseOutcome {
  const limits = getModelStructuralLimits();

  if (jsonBytes > limits.maxJsonBytes) return { ok: false, reason: 'JSON_TOO_LARGE' };

  // asset.version 2.x olmalı
  const version = doc.asset?.version;
  if (typeof version !== 'string' || !version.startsWith('2')) {
    return { ok: false, reason: 'BAD_ASSET' };
  }

  // extensionsUsed allowlist (fail-closed; bilinmeyen extension RED)
  if (doc.extensionsUsed !== undefined) {
    if (!Array.isArray(doc.extensionsUsed)) return { ok: false, reason: 'BAD_JSON' };
    for (const ext of doc.extensionsUsed) {
      if (typeof ext !== 'string' || !limits.allowedExtensions.has(ext)) {
        return { ok: false, reason: 'EXTENSION_NOT_ALLOWED' };
      }
    }
  }

  // buffers: GLB'de URI olamaz (BIN chunk kullanılır); GLTF'de yalnız data: URI.
  // Buffer'lar ayrıca embedded image bufferView'lerini gerçek baytlarla
  // doğrulamak için çözülür; çözümleme başarısızsa ilgili image reddedilir.
  const embeddedBuffers: Array<Uint8Array | null> = [];
  if (doc.buffers !== undefined) {
    if (!Array.isArray(doc.buffers)) return { ok: false, reason: 'BAD_JSON' };
    if (isGlb && doc.buffers.length > 1) return { ok: false, reason: 'BAD_JSON' };
    for (const buffer of doc.buffers) {
      if (!isPlainObject(buffer)) return { ok: false, reason: 'BAD_JSON' };
      if (isGlb) {
        if (buffer.uri !== undefined) return { ok: false, reason: 'EXTERNAL_URI' };
        embeddedBuffers.push(glbBin);
      } else if (buffer.uri !== undefined && !uriIsAllowed(buffer.uri)) {
        return { ok: false, reason: 'EXTERNAL_URI' };
      } else if (buffer.uri !== undefined) {
        const parsed = parseDataUri(buffer.uri);
        if (!parsed) return { ok: false, reason: 'EXTERNAL_URI' };
        embeddedBuffers.push(parsed.bytes);
      } else {
        embeddedBuffers.push(null);
      }
    }
  }

  // images: beyan edilen mimeType tek başına güvenlik kanıtı değildir.
  // bufferView/data URI içeriğinin gerçek container magic bytes'ı aynı türü
  // göstermelidir. SVG/HTML ve image polyglot'ları bu kontrolden geçemez.
  if (doc.images !== undefined) {
    if (!Array.isArray(doc.images)) return { ok: false, reason: 'BAD_JSON' };
    for (const image of doc.images) {
      if (!isPlainObject(image)) return { ok: false, reason: 'BAD_JSON' };
      const hasUri = image.uri !== undefined;
      const hasBufferView = image.bufferView !== undefined;
      if (hasUri === hasBufferView) return { ok: false, reason: 'BAD_JSON' };

      if (hasUri) {
        const parsed = parseDataUri(image.uri);
        if (!parsed || !DATA_IMAGE_MIME_WHITELIST.has(parsed.mime)) {
          return { ok: false, reason: 'EXTERNAL_URI' };
        }
        if (
          image.mimeType !== undefined &&
          (typeof image.mimeType !== 'string' ||
            !TEXTURE_MIME_WHITELIST.has(image.mimeType.toLowerCase()) ||
            image.mimeType.toLowerCase() !== parsed.mime)
        ) {
          return { ok: false, reason: 'BAD_TEXTURE_MIME' };
        }
        if (!validImageBytes(parsed.bytes, parsed.mime)) {
          return { ok: false, reason: 'BAD_TEXTURE_MIME' };
        }
        continue;
      }

      if (
        typeof image.mimeType !== 'string' ||
        !TEXTURE_MIME_WHITELIST.has(image.mimeType.toLowerCase())
      ) {
        return { ok: false, reason: 'BAD_TEXTURE_MIME' };
      }
      const embedded = imageBufferViewBytes(doc, image, embeddedBuffers);
      if (!embedded || !validImageBytes(embedded, image.mimeType)) {
        return { ok: false, reason: 'BAD_TEXTURE_MIME' };
      }
    }
  }

  const textureCount = Array.isArray(doc.textures) ? doc.textures.length : 0;
  if (textureCount > limits.maxTextures) return { ok: false, reason: 'TOO_MANY_TEXTURES' };

  // Üçgen tahmini: index (SCALAR) accessor toplamı / 3; vertex üst sınırı
  // VEC3 accessor toplamı üzerinden ayrıca bağlanır.
  let indexCount = 0;
  let vec3Count = 0;
  if (doc.accessors !== undefined) {
    if (!Array.isArray(doc.accessors)) return { ok: false, reason: 'BAD_JSON' };
    for (const accessor of doc.accessors) {
      if (!isPlainObject(accessor)) return { ok: false, reason: 'BAD_JSON' };
      const count = accessor.count;
      const type = accessor.type;
      const componentType = accessor.componentType;
      if (count !== undefined && (typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > 2_000_000_000)) {
        return { ok: false, reason: 'BAD_JSON' };
      }
      if (typeof count === 'number') {
        if (type === 'SCALAR' && [5121, 5123, 5125].includes(componentType as number)) {
          indexCount += count;
        } else if (type === 'VEC3' && componentType === 5126) {
          vec3Count += count;
        }
      }
    }
  }
  const triangleCount = Math.floor(indexCount / 3);
  if (triangleCount > limits.maxTriangles) return { ok: false, reason: 'TOO_MANY_TRIANGLES' };
  if (vec3Count > limits.maxTriangles * 3) return { ok: false, reason: 'TOO_MANY_TRIANGLES' };

  return { ok: true, result: { triangleCount, textureCount, jsonBytes } };
}

/** GLB (binary glTF) ayrıştırma — başlık, chunk sınırı ve JSON doğrulaması.
 *
 * GLB konteyneri LITTLE-ENDIAN'dır (glTF 2.0 spec): magic 0x46546C67
 * 'glTF' baytlarının LE okunmasıdır; JSON/BIN chunk türleri de öyle. */
export function parseGlb(bytes: Uint8Array): ModelParseOutcome {
  if (bytes.length < 20) return { ok: false, reason: 'BAD_HEADER' }; // header + min JSON chunk
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const totalLength = view.getUint32(8, true);
  if (magic !== GLB_MAGIC) return { ok: false, reason: 'BAD_HEADER' };
  if (version !== 2) return { ok: false, reason: 'BAD_HEADER' };
  if (totalLength !== bytes.length) return { ok: false, reason: 'BAD_LENGTH' };

  let offset = 12;
  let jsonChunk: Uint8Array | null = null;
  let glbBin: Uint8Array | null = null;
  let binChunks = 0;
  let chunkIndex = 0;
  while (offset < totalLength) {
    if (offset + 8 > totalLength) return { ok: false, reason: 'BAD_CHUNKS' };
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    if (chunkLength < 0 || dataStart + chunkLength > totalLength) {
      return { ok: false, reason: 'BAD_CHUNKS' };
    }
    if (chunkIndex === 0) {
      if (chunkType !== CHUNK_TYPE_JSON) return { ok: false, reason: 'BAD_CHUNKS' };
      jsonChunk = bytes.subarray(dataStart, dataStart + chunkLength);
    } else if (chunkType === CHUNK_TYPE_BIN) {
      binChunks += 1;
      if (binChunks > 1) return { ok: false, reason: 'BAD_CHUNKS' };
      glbBin = bytes.subarray(dataStart, dataStart + chunkLength);
    } else {
      return { ok: false, reason: 'BAD_CHUNKS' }; // bilinmeyen chunk türü — fail-closed
    }
    offset = dataStart + chunkLength;
    chunkIndex += 1;
  }
  if (!jsonChunk) return { ok: false, reason: 'BAD_CHUNKS' };

  let doc: GltfJson;
  try {
    doc = JSON.parse(new TextDecoder().decode(jsonChunk)) as GltfJson;
  } catch {
    return { ok: false, reason: 'BAD_JSON' };
  }
  if (!isPlainObject(doc)) return { ok: false, reason: 'BAD_JSON' };

  return validateGltfJson(doc, jsonChunk.length, true, glbBin);
}

/** GLTF (JSON) ayrıştırma. */
export function parseGltf(bytes: Uint8Array): ModelParseOutcome {
  let doc: GltfJson;
  try {
    doc = JSON.parse(new TextDecoder().decode(bytes)) as GltfJson;
  } catch {
    return { ok: false, reason: 'BAD_JSON' };
  }
  if (!isPlainObject(doc)) return { ok: false, reason: 'BAD_JSON' };
  return validateGltfJson(doc, bytes.length, false);
}
