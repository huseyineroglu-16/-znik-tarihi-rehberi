import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * GET /media/public/[...key] — yerel PUBLIC media sunum route'u testleri
 * (spec §10.1/§10.4; CDN env'siz yerel geliştirme fallback'i).
 *
 * Güvenlik iddiaları:
 *  - Path traversal reddi (isValidStorageKey ZORUNLU — '..' biçimsel olarak
 *    imkânsız; 404 döner, varlık numarasyonu sızmaz).
 *  - YALNIZCA public (promote edilmiş) alan servis edilir — karantina
 *    anahtarı 404 (karantina/public ayrımı §10.1).
 *  - Content-Type uzantı whitelist'inden; nosniff + immutable cache.
 */

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    siteModel: { findFirst: vi.fn(async () => ({ id: 'public-media' })) },
    mapModel3D: { findFirst: vi.fn(async () => ({ id: 'public-media' })) },
    audio: { findFirst: vi.fn(async () => ({ id: 'public-media' })) },
    siteCategory: { findFirst: vi.fn(async () => null) },
    auditLog: { create: vi.fn(async () => ({ id: 'audit-1' })) },
  },
}));

import { NextRequest } from 'next/server';
import { GET } from '../route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import { setUploadStorageForTests, generateStorageKey } from '@/lib/upload/storage';
import { MemoryStorage } from '@/lib/upload/__tests__/helpers';

const storage = new MemoryStorage();

function req(
  path: string,
  method = 'GET',
  headers?: Record<string, string>,
): NextRequest {
  return new NextRequest(`http://localhost:3199${path}`, { method, headers });
}

function ctx(key: string[]) {
  return { params: Promise.resolve({ key }) };
}

beforeEach(() => {
  storage.files.clear();
  storage.promoted.length = 0;
  storage.deleted.length = 0;
  storage.revoked.length = 0;
  setUploadStorageForTests(storage);
  resetRateLimitStoreForTests();
});

afterEach(() => {
  setUploadStorageForTests(undefined);
  resetRateLimitStoreForTests();
});

describe('GET /media/public/[...key]', () => {
  it('promote edilmiş dosya 200 + whitelist content-type + nosniff + immutable cache', async () => {
    const data = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const { key } = await storage.putQuarantine(data, { contentType: 'image/png', extension: 'png' });
    await storage.promoteToPublic(key, { contentType: 'image/png' });

    const res = await GET(req(`/media/public/${key}`), ctx(key.split('/')));

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('content-disposition')).toBe('inline');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(data);
  });

  it('GLB dosyası model/gltf-binary + attachment (çalıştırılamaz) olarak servis edilir', async () => {
    const data = new Uint8Array([0x67, 0x6c, 0x54, 0x46]);
    const { key } = await storage.putQuarantine(data, {
      contentType: 'model/gltf-binary',
      extension: 'glb',
    });
    await storage.promoteToPublic(key, { contentType: 'model/gltf-binary' });

    const res = await GET(req(`/media/public/${key}`), ctx(key.split('/')));

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('model/gltf-binary');
    expect(res.headers.get('content-disposition')).toBe('attachment');
  });

  it('CORS: sandboxed viewer (Origin: null) wildcard ACAO alır — credentials header YOK (§8.5/§10.5)', async () => {
    const data = new Uint8Array([0x67, 0x6c, 0x54, 0x46]);
    const { key } = await storage.putQuarantine(data, {
      contentType: 'model/gltf-binary',
      extension: 'glb',
    });
    await storage.promoteToPublic(key, { contentType: 'model/gltf-binary' });

    const res = await GET(
      req(`/media/public/${key}`, 'GET', { origin: 'null' }),
      ctx(key.split('/')),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-methods')).toBe('GET, OPTIONS');
    expect(res.headers.get('vary')).toBe('Origin');
    // Wildcard + credentials YASAK (AGENTS.md §7) — header asla yazılmaz.
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('CORS: herhangi bir cross-origin de wildcard alır; güvenlik headerları korunur', async () => {
    const data = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const { key } = await storage.putQuarantine(data, {
      contentType: 'image/png',
      extension: 'png',
    });
    await storage.promoteToPublic(key, { contentType: 'image/png' });

    const res = await GET(
      req(`/media/public/${key}`, 'GET', { origin: 'https://evil.example' }),
      ctx(key.split('/')),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('access-control-allow-credentials')).toBeNull();
    // CORS eklenmesi mevcut güvenlik headerlarını bozmaz.
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  });

  it('OPTIONS kanonik preflight yolundan 204 döner (paralel CORS kopyası yok)', async () => {
    const res = await GET(
      req('/media/public/2026/11111111-1111-4111-8111-111111111111.png', 'OPTIONS'),
      ctx(['2026', '11111111-1111-4111-8111-111111111111.png']),
    );
    expect(res.status).toBe(204);
  });

  it('path traversal denemesi 404 (anahtar biçimi reddedilir)', async () => {
    const res = await GET(
      req('/media/public/../../etc/passwd'),
      ctx(['..', '..', 'etc', 'passwd']),
    );
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('NOT_FOUND');
  });

  it('encoded traversal benzeri segmentler 404', async () => {
    const res = await GET(
      req('/media/public/%2e%2e/%2e%2e/secret'),
      ctx(['%2e%2e', '%2e%2e', 'secret']),
    );
    expect(res.status).toBe(404);
  });

  it('karantinadaki (promote EDİLMEMİŞ) anahtar 404 — karantina asla servis edilmez', async () => {
    const { key } = await storage.putQuarantine(new Uint8Array([1, 2, 3]), {
      contentType: 'image/png',
      extension: 'png',
    });
    // promoteToPublic ÇAĞRILMADI — dosya yalnız karantinada.

    const res = await GET(req(`/media/public/${key}`), ctx(key.split('/')));
    expect(res.status).toBe(404);
  });

  it('revoke edilmiş local public dosya 404 olur', async () => {
    const { key } = await storage.putQuarantine(new Uint8Array([1, 2, 3]), {
      contentType: 'image/png',
      extension: 'png',
    });
    await storage.promoteToPublic(key, { contentType: 'image/png' });
    await storage.deletePublic(key);

    const res = await GET(req(`/media/public/${key}`), ctx(key.split('/')));
    expect(res.status).toBe(404);
    expect(storage.revoked).toContain(key);
  });

  it('biçimsel olarak geçerli ama var olmayan anahtar 404', async () => {
    const key = generateStorageKey('glb');
    const res = await GET(req(`/media/public/${key}`), ctx(key.split('/')));
    expect(res.status).toBe(404);
  });

  it('whitelist dışı uzantı (svg/exe) 404 — fail-closed', async () => {
    const res = await GET(
      req('/media/public/2026/11111111-1111-4111-8111-111111111111.svg'),
      ctx(['2026', '11111111-1111-4111-8111-111111111111.svg']),
    );
    expect(res.status).toBe(404);
  });

  it('POST gibi gövdeli metotlar 405 (metot kısıtı)', async () => {
    const res = await GET(
      req('/media/public/2026/11111111-1111-4111-8111-111111111111.png', 'POST'),
      ctx(['2026', '11111111-1111-4111-8111-111111111111.png']),
    );
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toContain('GET');
  });
});
