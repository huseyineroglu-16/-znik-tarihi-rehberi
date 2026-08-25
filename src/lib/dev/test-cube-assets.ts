/**
 * DEV-ONLY test varlıkları — procedural küp GLB + poster PNG üreteci.
 *
 * Amaç: /api/test-cube akışının (upload pipeline → publish-gate → harita
 * rozeti → sandbox viewer) uçtan uca doğrulanabilmesi için yapısal olarak
 * GEÇERLİ, zararsız, deterministik örnek dosyalar üretmek.
 *
 * Güvenlik:
 *  - Bu modül YALNIZCA dev/test test endpoint'i tarafından çağrılır;
 *    flag + loopback/secret gate geçilmezse route 404 döner (fail-closed).
 *  - Üretilen GLB kanonik doğrulamadan (validateUpload → parseGlb) geçmek
 *    ZORUNDADIR — hiçbir doğrulama bypass edilmez; external URI, extension
 *    ve texture İÇERMEZ (spec §10.3/§10.5).
 *  - PNG, sharp tarafından decode edilebilir olmalıdır (validateImage).
 */

// ─────────────────────────── Küp GLB ───────────────────────────

/** Eksen hizalı birim küp: 8 köşe, 12 üçgen (36 index). */
const CUBE_VERTICES = new Float32Array([
  -0.5, -0.5, -0.5, // 0
  0.5, -0.5, -0.5, // 1
  0.5, 0.5, -0.5, // 2
  -0.5, 0.5, -0.5, // 3
  -0.5, -0.5, 0.5, // 4
  0.5, -0.5, 0.5, // 5
  0.5, 0.5, 0.5, // 6
  -0.5, 0.5, 0.5, // 7
]);

const CUBE_INDICES = new Uint16Array([
  // alt (-Y)
  0, 1, 5, 0, 5, 4,
  // üst (+Y)
  3, 7, 6, 3, 6, 2,
  // ön (+Z)
  4, 5, 6, 4, 6, 7,
  // arka (-Z)
  1, 0, 3, 1, 3, 2,
  // sol (-X)
  0, 4, 7, 0, 7, 3,
  // sağ (+X)
  5, 1, 2, 5, 2, 6,
]);

/**
 * Yapısal olarak geçerli GLB (glTF 2.0 binary) üretir:
 * tek mesh (küp), tek material, external URI/extension/texture YOK.
 * parseGlb'nin TÜM kontrollerinden geçer (magic, toplam uzunluk, chunk
 * sırası, asset.version 2.x, buffer URI yok, üçgen/texture limitleri).
 */
export function buildTestCubeGlb(): Uint8Array {
  const positions = new Uint8Array(CUBE_VERTICES.buffer.slice(0));
  const indices = new Uint8Array(CUBE_INDICES.buffer.slice(0));
  // BIN chunk: positions (96 B) + indices (72 B) = 168 B (4'e hizalı).
  const binLength = positions.length + indices.length;
  const bin = new Uint8Array(binLength);
  bin.set(positions, 0);
  bin.set(indices, positions.length);

  const gltf = {
    asset: { version: '2.0', generator: 'iznik-test-cube (dev-only)' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [
      {
        primitives: [
          { attributes: { POSITION: 0 }, indices: 1, material: 0 },
        ],
      },
    ],
    materials: [
      {
        name: 'test-cube',
        pbrMetallicRoughness: {
          baseColorFactor: [0.25, 0.66, 0.82, 1],
          metallicFactor: 0.1,
          roughnessFactor: 0.8,
        },
      },
    ],
    accessors: [
      {
        bufferView: 0,
        byteOffset: 0,
        componentType: 5126, // FLOAT
        count: 8,
        type: 'VEC3',
        min: [-0.5, -0.5, -0.5],
        max: [0.5, 0.5, 0.5],
      },
      {
        bufferView: 1,
        byteOffset: 0,
        componentType: 5123, // UNSIGNED_SHORT
        count: 36,
        type: 'SCALAR',
      },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.length },
      { buffer: 0, byteOffset: positions.length, byteLength: indices.length },
    ],
    buffers: [{ byteLength: binLength }],
  };

  // JSON chunk: UTF-8, 4 bayt hizasına boşluk (0x20) ile pad'lenir.
  const jsonText = JSON.stringify(gltf);
  const jsonRaw = new TextEncoder().encode(jsonText);
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonChunk = new Uint8Array(jsonRaw.length + jsonPad);
  jsonChunk.set(jsonRaw, 0);
  jsonChunk.fill(0x20, jsonRaw.length);

  const totalLength = 12 + 8 + jsonChunk.length + 8 + bin.length;
  const glb = new Uint8Array(totalLength);
  const view = new DataView(glb.buffer);

  // Header: magic 'glTF', version 2, toplam uzunluk (little-endian).
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLength, true);

  // Chunk 0: JSON
  view.setUint32(12, jsonChunk.length, true);
  view.setUint32(16, 0x4e4f534a, true); // 'JSON'
  glb.set(jsonChunk, 20);

  // Chunk 1: BIN
  const binHeader = 20 + jsonChunk.length;
  view.setUint32(binHeader, bin.length, true);
  view.setUint32(binHeader + 4, 0x004e4942, true); // 'BIN\0'
  glb.set(bin, binHeader + 8);

  return glb;
}

// ─────────────────────────── Poster PNG ───────────────────────────

/** CRC32 (PNG chunk bütünlüğü; sharp decode bunu doğrular). */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i]!;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const chunk = new Uint8Array(8 + data.length + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length); // big-endian (PNG)
  chunk.set(typeBytes, 4);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  return chunk;
}

/**
 * 256×256 RGB PNG poster üretir (teal zemin + koyu merkez kare — küp
 * silüeti). Yalnızca filter-0 scanline'lar; zlib deflate (node:zlib).
 */
export async function buildTestPosterPng(): Promise<Uint8Array> {
  const { deflateSync } = await import('node:zlib');

  const width = 256;
  const height = 256;
  const raw = new Uint8Array(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 3);
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const inSquare = x >= 64 && x < 192 && y >= 64 && y < 192;
      const offset = rowStart + 1 + x * 3;
      raw[offset] = inSquare ? 0x0b : 0x0e;
      raw[offset + 1] = inSquare ? 0x1f : 0x8f;
      raw[offset + 2] = inSquare ? 0x28 : 0x96;
    }
  }

  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width);
  ihdrView.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: truecolor RGB
  // compression(10)=0, filter(11)=0, interlace(12)=0

  const idat = new Uint8Array(deflateSync(raw));
  const iend = new Uint8Array(0);

  const parts = [
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', iend),
  ];
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const png = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }
  return png;
}
