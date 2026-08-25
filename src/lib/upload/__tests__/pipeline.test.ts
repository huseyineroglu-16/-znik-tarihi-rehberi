import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { processUpload } from '@/lib/upload/pipeline';
import { EicarMockScanner, EICAR_TEST_STRING } from '@/lib/upload/malware-scan';
import { setMalwareScannerForTests } from '@/lib/upload/malware-scan';
import { setUploadStorageForTests } from '@/lib/upload/storage';
import {
  MemoryStorage,
  buildGlb,
  buildJpeg,
  buildJpegWithExifGps,
  buildMp3WithId3,
  buildWav,
  makeScanner,
} from './helpers';

const auditCreate = vi.mocked(prisma.auditLog.create);

const storage = new MemoryStorage();

const CTX = { ipAddress: null, userAgent: 'vitest', requestId: 'req-test' };

const auditActions = () =>
  auditCreate.mock.calls.map((c) => c[0].data as { action: string; result: string });

function latin1(data: Uint8Array): string {
  return Buffer.from(data).toString('latin1');
}

describe('processUpload — kanonik upload hattı (spec §10.1–§10.7, §21.5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auditCreate.mockResolvedValue({} as never);
    // Paylaşılan mock storage her testte temiz başlar
    storage.files.clear();
    storage.promoted.length = 0;
    storage.deleted.length = 0;
    setUploadStorageForTests(storage);
    setMalwareScannerForTests(makeScanner('CLEAN'));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    setUploadStorageForTests(undefined);
    setMalwareScannerForTests(undefined);
  });

  // ───────────────────────── Negatif: §21.5 ─────────────────────────

  it('.exe upload reddedilir (uzantı whitelist)', async () => {
    const result = await processUpload({
      kind: 'model',
      data: new TextEncoder().encode('MZ fake exe content'),
      originalFilename: 'trojan.exe',
      actorId: 'admin-1',
      requestContext: CTX,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.stage).toBe('validate');
      expect(result.error.code).toBe('INVALID_FILE');
    }
    expect(storage.files.size).toBe(0);
  });

  it('.js upload reddedilir', async () => {
    const result = await processUpload({
      kind: 'image',
      data: new TextEncoder().encode('console.log("xss")'),
      originalFilename: 'payload.js',
      actorId: 'admin-1',
      requestContext: CTX,
    });
    expect(result.ok).toBe(false);
    expect(storage.files.size).toBe(0);
  });

  it('.html upload reddedilir', async () => {
    const result = await processUpload({
      kind: 'image',
      data: new TextEncoder().encode('<!DOCTYPE html><script>alert(1)</script>'),
      originalFilename: 'page.html',
      actorId: 'admin-1',
      requestContext: CTX,
    });
    expect(result.ok).toBe(false);
    expect(storage.files.size).toBe(0);
  });

  it('SVG reddedilir (§10.2 "SVG varsayılan olarak yasak")', async () => {
    const result = await processUpload({
      kind: 'image',
      data: new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><circle r="5"/></svg>',
      ),
      originalFilename: 'icon.svg',
      actorId: 'admin-1',
      requestContext: CTX,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_FILE');
    expect(storage.files.size).toBe(0);
  });

  it('MIME spoofing reddedilir: .jpg uzantı + text/html içerik', async () => {
    const result = await processUpload({
      kind: 'image',
      data: new TextEncoder().encode('<html><body>not an image</body></html>'),
      originalFilename: 'photo.jpg',
      actorId: 'admin-1',
      requestContext: CTX,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.stage).toBe('validate');
      expect(result.error.code).toBe('INVALID_FILE');
    }
    expect(storage.files.size).toBe(0);
  });

  it('magic bytes mismatch reddedilir: PNG içerik + .jpg uzantı', async () => {
    const png = new Uint8Array(await sharp({ create: { width: 20, height: 20, channels: 3, background: 'red' } }).png().toBuffer());
    const result = await processUpload({
      kind: 'image',
      data: png,
      originalFilename: 'actually-png.jpg',
      actorId: 'admin-1',
      requestContext: CTX,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('INVALID_FILE');
    expect(storage.files.size).toBe(0);
  });

  it('boyut limiti aşımı reddedilir (PAYLOAD_TOO_LARGE)', async () => {
    vi.stubEnv('UPLOAD_MAX_AUDIO_MB', '1');
    const oversized = buildWav(1); // 8000 Hz 8-bit → ~8 KB/sn; 200 sn ≈ 1,6 MB
    const wav = buildWav(200);
    expect(wav.length).toBeGreaterThan(1024 * 1024);
    expect(oversized.length).toBeGreaterThan(0);

    const result = await processUpload({
      kind: 'audio',
      data: wav,
      originalFilename: 'long.wav',
      actorId: 'admin-1',
      requestContext: CTX,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.stage).toBe('validate');
      expect(result.error.code).toBe('PAYLOAD_TOO_LARGE');
    }
    expect(storage.files.size).toBe(0);
  });

  it('invalid GLB parse reddedilir', async () => {
    // 'glTF' magic + geçersiz JSON chunk (little-endian konteyner)
    const json = new TextEncoder().encode('this is not json {{{');
    const total = 12 + 8 + json.length;
    const out = new Uint8Array(total);
    const view = new DataView(out.buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, total, true);
    view.setUint32(12, json.length, true);
    view.setUint32(16, 0x4e4f534a, true);
    out.set(json, 20);

    const result = await processUpload({
      kind: 'model',
      data: out,
      originalFilename: 'broken.glb',
      actorId: 'admin-1',
      requestContext: CTX,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.stage).toBe('validate');
      expect(result.error.code).toBe('INVALID_FILE');
    }
    expect(storage.files.size).toBe(0);
  });

  it('malware-positive dosya karantinada KALIR ve security_scan_failure audit yazılır', async () => {
    setMalwareScannerForTests(new EicarMockScanner());
    // EICAR imzası GLB BIN chunk'ında (sanitize modelde veriye DOKUNMAZ)
    const glb = buildGlb(
      { asset: { version: '2.0' } },
      new TextEncoder().encode(EICAR_TEST_STRING),
    );

    const result = await processUpload({
      kind: 'model',
      data: glb,
      originalFilename: 'infected.glb',
      actorId: 'admin-1',
      requestContext: CTX,
    });

    // Upload "başarılı" ama scan INFECTED → dosya karantinada kalır (silinmez)
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.scanStatus).toBe('INFECTED');
      // Karantina dosyası hâlâ duruyor (inceleme için — §10.4)
      expect(storage.files.has(result.quarantineKey)).toBe(true);
      expect(storage.deleted).not.toContain(result.quarantineKey);
    }
    // file_upload (scanStatus ile) + security_scan_failure audit'leri
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'file_upload', result: 'success' }),
    );
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'security_scan_failure', result: 'failure' }),
    );
  });

  it('audio metadata XSS denemesi temizlenir (ID3 etiketi düşer)', async () => {
    const xss = '<script>alert("xss")</script>';
    const mp3 = buildMp3WithId3(xss);
    expect(latin1(mp3)).toContain(xss); // girdi gerçekten taşıyor

    const result = await processUpload({
      kind: 'audio',
      data: mp3,
      originalFilename: 'guide.mp3',
      actorId: 'admin-1',
      requestContext: CTX,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const stored = storage.files.get(result.quarantineKey)!.data;
      const storedText = latin1(stored);
      expect(storedText).not.toContain('<script>');
      expect(storedText).not.toContain('ID3'); // ID3v2 başlığı tamamen düştü
      expect(result.metadata.stripped).toContain('id3v2');
    }
  });

  it('EXIF GPS temizlenir (§10.7)', async () => {
    const jpeg = await buildJpegWithExifGps();
    const before = await sharp(jpeg).metadata();
    expect(before.exif).toBeDefined(); // girdi gerçekten EXIF taşıyor

    const result = await processUpload({
      kind: 'image',
      data: jpeg,
      originalFilename: 'photo.jpg',
      actorId: 'admin-1',
      requestContext: CTX,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const stored = storage.files.get(result.quarantineKey)!.data;
      const after = await sharp(stored).metadata();
      expect(after.exif).toBeUndefined();
      expect(after.xmp).toBeUndefined();
      expect(result.metadata.stripped).toContain('gps');
    }
  });

  // ───────────────────────── Pozitif akış ─────────────────────────

  it('geçerli görsel: karantina→scan→checksum→audit akışı', async () => {
    const jpeg = await buildJpeg();
    const result = await processUpload({
      kind: 'image',
      data: jpeg,
      originalFilename: 'photo.jpg',
      actorId: 'admin-1',
      cityId: 'city-1',
      requestContext: CTX,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.scanStatus).toBe('CLEAN');
      expect(result.contentType).toBe('image/jpeg');
      // Checksum TEMİZLENMİŞ içerik üzerinden alınır (§10.1)
      const stored = storage.files.get(result.quarantineKey)!.data;
      expect(result.checksum).toBe(createHash('sha256').update(stored).digest('hex'));
      expect(result.checksum).toHaveLength(64); // SHA-256 hex
      // Anahtar rastgele UUID — orijinal dosya adı path'te YOK
      expect(result.quarantineKey).toMatch(/^[0-9]{4}\/[0-9a-f-]{36}\.jpg$/);
      expect(result.quarantineKey).not.toContain('photo');
    }
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'file_upload', result: 'success' }),
    );
    // Audit kaydı checksum + scan durumu içerir
    const uploadAudit = auditCreate.mock.calls
      .map((c) => c[0].data as { action: string; afterData?: Record<string, unknown> })
      .find((d) => d.action === 'file_upload');
    expect(uploadAudit?.afterData).toEqual(
      expect.objectContaining({ scanStatus: 'CLEAN', checksum: expect.any(String) }),
    );
  });

  it('geçerli GLB: üçgen sayısı çıkarılır, veri bit-düzeyinde korunur', async () => {
    const glb = buildGlb({
      asset: { version: '2.0' },
      accessors: [{ count: 30, type: 'SCALAR', componentType: 5123 }],
    });
    const result = await processUpload({
      kind: 'model',
      data: glb,
      originalFilename: 'wall.glb',
      actorId: 'admin-1',
      requestContext: CTX,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.metadata.triangleCount).toBe(10);
      expect(result.checksum).toBe(createHash('sha256').update(glb).digest('hex'));
    }
  });

  it('geçerli WAV: süre SUNUCU tarafında ölçülür', async () => {
    const wav = buildWav(2);
    const result = await processUpload({
      kind: 'audio',
      data: wav,
      originalFilename: 'intro.wav',
      actorId: 'admin-1',
      requestContext: CTX,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.metadata.durationSec).toBe(2);
    }
  });

  it('audit yazılamazsa karantina dosyası SİLİNİR ve işlem başarısız döner (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit db down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const jpeg = await buildJpeg();

    const result = await processUpload({
      kind: 'image',
      data: jpeg,
      originalFilename: 'photo.jpg',
      actorId: 'admin-1',
      requestContext: CTX,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.stage).toBe('audit');
      expect(result.error.code).toBe('INTERNAL_ERROR');
    }
    expect(storage.files.size).toBe(0); // karantina geri alındı
    expect(storage.deleted).toHaveLength(1);
    consoleSpy.mockRestore();
  });

  it('scanner EXCEPTION → ERROR (fail-closed: "taranamadı = temiz" YASAK)', async () => {
    setMalwareScannerForTests({
      name: 'test:throwing',
      scan: async () => {
        throw new Error('scanner exploded');
      },
    });
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const jpeg = await buildJpeg();

    const result = await processUpload({
      kind: 'image',
      data: jpeg,
      originalFilename: 'photo.jpg',
      actorId: 'admin-1',
      requestContext: CTX,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.scanStatus).toBe('ERROR');
      // ERROR → dosya karantinada kalır, publish-gate yayını engeller
      expect(storage.files.has(result.quarantineKey)).toBe(true);
    }
    consoleSpy.mockRestore();
  });
});
