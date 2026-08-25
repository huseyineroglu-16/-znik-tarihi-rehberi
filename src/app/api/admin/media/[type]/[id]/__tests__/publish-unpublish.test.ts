import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    siteModel: { findUnique: vi.fn(), update: vi.fn() },
    mapModel3D: { findUnique: vi.fn(), update: vi.fn() },
    audio: { findUnique: vi.fn(), update: vi.fn() },
    adminSession: { findUnique: vi.fn(), update: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { POST as publish } from '@/app/api/admin/media/[type]/[id]/publish/route';
import { POST as unpublish } from '@/app/api/admin/media/[type]/[id]/unpublish/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import { setUploadStorageForTests } from '@/lib/upload/storage';
import { MemoryStorage } from '@/lib/upload/__tests__/helpers';
import { buildSessionRecord, makeAdminRequest, routeCtx } from '../../../../__tests__/helpers';

const mapModelFindUnique = vi.mocked(prisma.mapModel3D.findUnique);
const mapModelUpdate = vi.mocked(prisma.mapModel3D.update);
const audioFindUnique = vi.mocked(prisma.audio.findUnique);
const audioUpdate = vi.mocked(prisma.audio.update);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);
const auditCreate = vi.mocked(prisma.auditLog.create);

const storage = new MemoryStorage();

const MODEL_ID = '33333333-3333-4333-8333-333333333333';
const CITY_ID = '11111111-1111-4111-8111-111111111111';
const GLB_KEY = '2026/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.glb';
const POSTER_KEY = '2026/aaaaaaaa-bbbb-4ccc-8ddd-ffffffffffff.jpg';

function mapModelRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: MODEL_ID,
    cityId: CITY_ID,
    published: false,
    publishedAt: null,
    malwareScanStatus: 'CLEAN',
    moderationStatus: 'APPROVED',
    glbUrl: `quarantine://${GLB_KEY}`,
    lowGlbUrl: null,
    posterUrl: `quarantine://${POSTER_KEY}`,
    modelFileChecksum: 'a'.repeat(64),
    lowModelFileChecksum: null,
    posterFileChecksum: 'a'.repeat(64),
    fileChecksum: 'a'.repeat(64),
    ...overrides,
  };
}

const auditActions = () =>
  auditCreate.mock.calls.map((c) => c[0].data as { action: string; result: string });

function ctx(type = 'map_model', id = MODEL_ID) {
  return routeCtx({ type, id });
}

describe('POST /api/admin/media/[type]/[id]/publish (spec §10.4, §5.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.example.test');
    resetRateLimitStoreForTests();
    storage.files.clear();
    storage.promoted.length = 0;
    storage.deleted.length = 0;
    storage.revoked.length = 0;
    setUploadStorageForTests(storage);
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord() as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    mapModelFindUnique.mockResolvedValue(mapModelRecord() as never);
    mapModelUpdate.mockResolvedValue({} as never);
    // Karantina dosyaları promote için mevcut
    storage.files.set(GLB_KEY, { data: new Uint8Array(4), contentType: 'model/gltf-binary' });
    storage.files.set(POSTER_KEY, { data: new Uint8Array(4), contentType: 'image/jpeg' });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    setUploadStorageForTests(undefined);
  });

  it('CLEAN + APPROVED → 200; karantina public alana promote edilir; audit publish', async () => {
    const response = await publish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`),
      ctx(),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { published: boolean };
    expect(body.published).toBe(true);

    // Her iki karantina dosyası public alana kopyalandı
    expect(storage.promoted).toEqual(expect.arrayContaining([GLB_KEY, POSTER_KEY]));
    // DB: published=true + public URL'ler
    const data = mapModelUpdate.mock.calls[0]![0].data as Record<string, unknown>;
    expect(data.published).toBe(true);
    expect(data.glbUrl).toMatch(/^https:\/\/cdn\.example\.test\/media\//);
    expect(data.posterUrl).toMatch(/^https:\/\/cdn\.example\.test\/media\//);
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'publish', entityType: 'map_model', result: 'success' }),
    );
  });

  it('scan PENDING → 409 PUBLISH_BLOCKED; promote/UPDATE YOK; karantina kalır', async () => {
    mapModelFindUnique.mockResolvedValue(
      mapModelRecord({ malwareScanStatus: 'PENDING' }) as never,
    );

    const response = await publish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`),
      ctx(),
    );

    expect(response.status).toBe(409);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe('PUBLISH_BLOCKED');
    expect(body.error.message).not.toMatch(/internal|stack/i);
    expect(mapModelUpdate).not.toHaveBeenCalled();
    expect(storage.promoted).toHaveLength(0);
    // Reddedilen yayın denemesi güvenlik olayı olarak audit'lendi
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'publish', result: 'failure' }),
    );
  });

  it('scan INFECTED → 409 (malware-positive dosya yayınlanamaz)', async () => {
    mapModelFindUnique.mockResolvedValue(
      mapModelRecord({ malwareScanStatus: 'INFECTED' }) as never,
    );
    const response = await publish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`),
      ctx(),
    );
    expect(response.status).toBe(409);
    expect(mapModelUpdate).not.toHaveBeenCalled();
  });

  it('moderation PENDING → 409 NOT_APPROVED', async () => {
    mapModelFindUnique.mockResolvedValue(
      mapModelRecord({ moderationStatus: 'PENDING' }) as never,
    );
    const response = await publish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`),
      ctx(),
    );
    expect(response.status).toBe(409);
    expect(mapModelUpdate).not.toHaveBeenCalled();
  });

  it('CLEAN + APPROVED olsa bile allowlist dışı mevcut URL publish edilmez', async () => {
    mapModelFindUnique.mockResolvedValue(
      mapModelRecord({ glbUrl: 'https://evil.example/model.glb' }) as never,
    );

    const response = await publish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`),
      ctx(),
    );

    expect(response.status).toBe(409);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('PUBLISH_BLOCKED');
    expect(mapModelUpdate).not.toHaveBeenCalled();
    expect(storage.promoted).toHaveLength(0);
  });

  it('EDITOR rolü → 403 FORBIDDEN_ROLE (§5.2 Editor publish EDEMEZ)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const response = await publish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`),
      ctx(),
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN_ROLE');
    expect(mapModelUpdate).not.toHaveBeenCalled();
    expect(storage.promoted).toHaveLength(0);
  });

  it('cityAccess dışı → 403 FORBIDDEN_CITY', async () => {
    cityAccessFindUnique.mockResolvedValue(null as never);
    const response = await publish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`),
      ctx(),
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN_CITY');
  });

  it('CSRF yok → 403; oturum yok → 401', async () => {
    const noCsrf = await publish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`, { csrf: 'missing' }),
      ctx(),
    );
    expect(noCsrf.status).toBe(403);

    const noSession = await publish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`, { session: false }),
      ctx(),
    );
    expect(noSession.status).toBe(401);
    expect(mapModelUpdate).not.toHaveBeenCalled();
  });

  it('zaten yayında → idempotent 200; update/promote/audit YOK', async () => {
    mapModelFindUnique.mockResolvedValue(
      mapModelRecord({ published: true, publishedAt: new Date() }) as never,
    );
    const response = await publish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`),
      ctx(),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { alreadyPublished: boolean };
    expect(body.alreadyPublished).toBe(true);
    expect(mapModelUpdate).not.toHaveBeenCalled();
    expect(storage.promoted).toHaveLength(0);
  });

  it('geçersiz type → 400; geçersiz id → 400; kayıt yok → 404', async () => {
    const badType = await publish(
      makeAdminRequest('/api/admin/media/video/1/publish'),
      ctx('video'),
    );
    expect(badType.status).toBe(400);

    const badId = await publish(
      makeAdminRequest('/api/admin/media/map_model/not-uuid/publish'),
      ctx('map_model', 'not-uuid'),
    );
    expect(badId.status).toBe(400);

    mapModelFindUnique.mockResolvedValue(null as never);
    const notFound = await publish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`),
      ctx(),
    );
    expect(notFound.status).toBe(404);
  });

  it('audio tipi: CLEAN+APPROVED → yayınlanır (url alanı promote edilir)', async () => {
    const audioId = '44444444-4444-4444-8444-444444444444';
    const audioKey = '2026/99999999-9999-4999-8999-999999999999.mp3';
    audioFindUnique.mockResolvedValue({
      id: audioId,
      cityId: CITY_ID,
      published: false,
      publishedAt: null,
      malwareScanStatus: 'CLEAN',
      moderationStatus: 'APPROVED',
      url: `quarantine://${audioKey}`,
      fileChecksum: 'a'.repeat(64),
    } as never);
    audioUpdate.mockResolvedValue({} as never);
    storage.files.set(audioKey, { data: new Uint8Array(4), contentType: 'audio/mpeg' });

    const response = await publish(
      makeAdminRequest(`/api/admin/media/audio/${audioId}/publish`),
      ctx('audio', audioId),
    );

    expect(response.status).toBe(200);
    expect(storage.promoted).toContain(audioKey);
    const data = audioUpdate.mock.calls[0]![0].data as Record<string, unknown>;
    expect(data.published).toBe(true);
    expect(data.url).toMatch(/^https:\/\/cdn\.example\.test\/media\//);
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'publish', entityType: 'audio', result: 'success' }),
    );
  });

  it('audit yazılamazsa DB güncellemesi GERİ ALINIR (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit db down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await publish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`),
      ctx(),
    );

    expect(response.status).toBe(500);
    // 1. çağrı: published=true; 2. çağrı (rollback): published=false
    expect(mapModelUpdate).toHaveBeenCalledTimes(2);
    const rollback = mapModelUpdate.mock.calls[1]![0].data as Record<string, unknown>;
    expect(rollback.published).toBe(false);
    expect(rollback.glbUrl).toBe(`quarantine://${GLB_KEY}`); // karantina referansına dönüş
    expect(storage.revoked).toEqual(expect.arrayContaining([GLB_KEY, POSTER_KEY]));
    consoleSpy.mockRestore();
  });

  it('DB update failure compensates every promoted public object', async () => {
    mapModelUpdate.mockRejectedValueOnce(new Error('db unavailable'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await publish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`),
      ctx(),
    );

    expect(response.status).toBe(500);
    expect(storage.revoked).toEqual(expect.arrayContaining([GLB_KEY, POSTER_KEY]));
    await expect(storage.readPublic(GLB_KEY)).resolves.toBeNull();
    consoleSpy.mockRestore();
  });

  it('second promote failure compensates objects from the first promote too', async () => {
    const lowKey = '2026/aaaaaaaa-bbbb-4ccc-8ddd-111111111111.glb';
    storage.files.set(lowKey, { data: new Uint8Array(4), contentType: 'model/gltf-binary' });
    mapModelFindUnique.mockResolvedValue(
      mapModelRecord({
        lowGlbUrl: `quarantine://${lowKey}`,
        lowModelFileChecksum: 'a'.repeat(64),
      }) as never,
    );
    const promote = storage.promoteToPublic.bind(storage);
    let calls = 0;
    vi.spyOn(storage, 'promoteToPublic').mockImplementation(async (key, options) => {
      calls += 1;
      if (calls === 2) throw new Error('provider timeout');
      return promote(key, options);
    });
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await publish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/publish`),
      ctx(),
    );

    expect(response.status).toBe(500);
    expect(storage.revoked).toEqual(expect.arrayContaining([GLB_KEY, lowKey]));
    await expect(storage.readPublic(GLB_KEY)).resolves.toBeNull();
    await expect(storage.readPublic(lowKey)).resolves.toBeNull();
    consoleSpy.mockRestore();
  });
});

describe('POST /api/admin/media/[type]/[id]/unpublish (spec §5.4 içerik geri çekme)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.example.test');
    resetRateLimitStoreForTests();
    storage.files.clear();
    storage.promoted.length = 0;
    storage.deleted.length = 0;
    storage.revoked.length = 0;
    setUploadStorageForTests(storage);
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord() as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    mapModelUpdate.mockResolvedValue({} as never);
    mapModelFindUnique.mockResolvedValue(
      mapModelRecord({
        published: true,
        publishedAt: new Date(),
        glbUrl: `https://cdn.example.test/media/${GLB_KEY}`,
        posterUrl: `https://cdn.example.test/media/${POSTER_KEY}`,
      }) as never,
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    setUploadStorageForTests(undefined);
  });

  it('yayındaki kayıt → 200; published=false; URL alanları quarantine referansına DÖNER', async () => {
    const response = await unpublish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/unpublish`),
      ctx(),
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { published: boolean };
    expect(body.published).toBe(false);

    const data = mapModelUpdate.mock.calls[0]![0].data as Record<string, unknown>;
    expect(data.published).toBe(false);
    expect(data.publishedAt).toBeNull();
    expect(data.glbUrl).toBe(`quarantine://${GLB_KEY}`);
    expect(data.posterUrl).toBe(`quarantine://${POSTER_KEY}`);
    expect(storage.revoked).toEqual(expect.arrayContaining([GLB_KEY, POSTER_KEY]));
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'unpublish', entityType: 'map_model', result: 'success' }),
    );
  });

  it('unpublish HER ZAMAN mümkün: scan INFECTED olsa bile yayın kapanır', async () => {
    mapModelFindUnique.mockResolvedValue(
      mapModelRecord({
        published: true,
        publishedAt: new Date(),
        malwareScanStatus: 'INFECTED',
        glbUrl: `https://cdn.example.test/media/${GLB_KEY}`,
        posterUrl: `https://cdn.example.test/media/${POSTER_KEY}`,
      }) as never,
    );

    const response = await unpublish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/unpublish`),
      ctx(),
    );

    expect(response.status).toBe(200); // publish-gate unpublish'i ENGELLEMEZ
    expect(mapModelUpdate).toHaveBeenCalledTimes(1);
  });

  it('zaten yayında değil → idempotent 200; update YOK', async () => {
    mapModelFindUnique.mockResolvedValue(mapModelRecord({ published: false }) as never);
    const response = await unpublish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/unpublish`),
      ctx(),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { alreadyUnpublished: boolean };
    expect(body.alreadyUnpublished).toBe(true);
    expect(mapModelUpdate).not.toHaveBeenCalled();
  });

  it('EDITOR rolü → 403 (unpublish de ayrıcalıklı mutasyon)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const response = await unpublish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/unpublish`),
      ctx(),
    );
    expect(response.status).toBe(403);
    expect(mapModelUpdate).not.toHaveBeenCalled();
  });

  it('CSRF yok → 403; geçersiz type → 400', async () => {
    const noCsrf = await unpublish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/unpublish`, { csrf: 'missing' }),
      ctx(),
    );
    expect(noCsrf.status).toBe(403);

    const badType = await unpublish(
      makeAdminRequest('/api/admin/media/place/1/unpublish'),
      ctx('place'),
    );
    expect(badType.status).toBe(400);
  });

  it('audit yazılamazsa DB güncellemesi GERİ ALINIR (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit db down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await unpublish(
      makeAdminRequest(`/api/admin/media/map_model/${MODEL_ID}/unpublish`),
      ctx(),
    );

    expect(response.status).toBe(500);
    expect(mapModelUpdate).toHaveBeenCalledTimes(2);
    const rollback = mapModelUpdate.mock.calls[1]![0].data as Record<string, unknown>;
    expect(rollback.published).toBe(true); // yayın durumuna geri alındı
    consoleSpy.mockRestore();
  });
});
