import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findUnique: vi.fn() },
    site: { findUnique: vi.fn() },
    mapModel3D: { create: vi.fn(), delete: vi.fn() },
    adminSession: { findUnique: vi.fn(), update: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { POST as uploadMapModel } from '@/app/api/admin/map-models/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import { setMalwareScannerForTests } from '@/lib/upload/malware-scan';
import { setUploadStorageForTests } from '@/lib/upload/storage';
import {
  MemoryStorage,
  buildGlb,
  buildJpeg,
  makeScanner,
  toFile,
} from '@/lib/upload/__tests__/helpers';
import { buildSessionRecord, makeAdminRequest, routeCtx } from '../../__tests__/helpers';

const cityFindUnique = vi.mocked(prisma.city.findUnique);
const siteFindUnique = vi.mocked(prisma.site.findUnique);
const create = vi.mocked(prisma.mapModel3D.create);
const deleteModel = vi.mocked(prisma.mapModel3D.delete);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);
const auditCreate = vi.mocked(prisma.auditLog.create);

const storage = new MemoryStorage();
const ROUTE_CTX = routeCtx({});

const GLB = buildGlb({ asset: { version: '2.0' } });

function validForm(overrides: Record<string, string | File> = {}): FormData {
  const form = new FormData();
  form.append('cityId', '11111111-1111-4111-8111-111111111111');
  form.append('name', JSON.stringify({ tr: 'Bizans Surları', en: 'Byzantine Walls' }));
  form.append('category', 'city_wall');
  form.append('lat', '40.4291');
  form.append('lng', '29.7211');
  form.append('model', toFile(GLB, 'wall.glb', 'model/gltf-binary'));
  form.append('poster', toFile(new Uint8Array(1024), 'poster.jpg', 'image/jpeg'));
  // Override'lar MEVCUT alanı DEĞİŞTİRİR (FormData yinelenen anahtara izin verir;
  // form.get() ilk değeri döndürdüğü için delete+append gerekir).
  for (const [key, value] of Object.entries(overrides)) {
    form.delete(key);
    form.append(key, value);
  }
  return form;
}

/** Poster için gerçek (sharp-doğrulanabilir) JPEG üretir. */
async function validFormWithRealPoster(overrides: Record<string, string | File> = {}) {
  const form = validForm(overrides);
  form.delete('poster');
  form.append('poster', toFile(await buildJpeg(), 'poster.jpg', 'image/jpeg'));
  return form;
}

const auditActions = () =>
  auditCreate.mock.calls.map((c) => c[0].data as { action: string; result: string });

describe('POST /api/admin/map-models (spec §7.6, §10, §8.5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    storage.files.clear();
    storage.promoted.length = 0;
    storage.deleted.length = 0;
    setUploadStorageForTests(storage);
    setMalwareScannerForTests(makeScanner('CLEAN'));
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord() as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: 'city-1' } as never);
    cityFindUnique.mockResolvedValue({ id: '11111111-1111-4111-8111-111111111111' } as never);
    create.mockResolvedValue({ id: 'mm-1' } as never);
    deleteModel.mockResolvedValue({} as never);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    setUploadStorageForTests(undefined);
    setMalwareScannerForTests(undefined);
  });

  it('geçerli yükleme → 201, karantina referansları, published=false, audit zinciri', async () => {
    const form = await validFormWithRealPoster();
    const response = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form }),
      ROUTE_CTX,
    );

    expect(response.status).toBe(201);
    const body = (await response.json()) as { published: boolean; malwareScanStatus: string };
    expect(body.published).toBe(false);
    expect(body.malwareScanStatus).toBe('CLEAN');

    const data = create.mock.calls[0]![0].data as Record<string, unknown>;
    expect(data.published).toBe(false);
    expect(data.moderationStatus).toBe('PENDING');
    expect(data.glbUrl).toMatch(/^quarantine:\/\/\d{4}\/[0-9a-f-]+\.glb$/);
    expect(data.posterUrl).toMatch(/^quarantine:\/\/\d{4}\/[0-9a-f-]+\.(jpg|jpeg|png|webp|avif)$/);
    expect(data.minZoom).toBe(12); // varsayılan
    expect(data.maxZoom).toBe(20);
    expect(data.lat).toBe(40.4291);
    expect(data.fileChecksum).toMatch(/^[0-9a-f]{64}$/); // SHA-256
    // Orijinal dosya adı URL'de YOK
    expect(String(data.glbUrl)).not.toContain('wall');
    // Audit: her dosya için file_upload + kayıt için create
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'file_upload', result: 'success' }),
    );
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'create', entityType: 'map_model', result: 'success' }),
    );
  });

  it('CSRF cookie/header yok → 403 CSRF_FAILED', async () => {
    const form = await validFormWithRealPoster();
    const response = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form, csrf: 'missing' }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('CSRF_FAILED');
    expect(create).not.toHaveBeenCalled();
  });

  it('EDITOR rolü → 403 FORBIDDEN_ROLE (upload yetkisi yok)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const form = await validFormWithRealPoster();
    const response = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN_ROLE');
    expect(create).not.toHaveBeenCalled();
  });

  it('cityAccess dışı şehir → 403 FORBIDDEN_CITY', async () => {
    cityAccessFindUnique.mockResolvedValue(null as never);
    const form = await validFormWithRealPoster();
    const response = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN_CITY');
    expect(create).not.toHaveBeenCalled();
    expect(storage.files.size).toBe(0);
  });

  it('oturum yok → 401', async () => {
    const form = await validFormWithRealPoster();
    const response = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form, session: false }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(401);
    expect(create).not.toHaveBeenCalled();
  });

  it('oturumsuz chunked multipart gövde parse edilmeden → 401 (upload DoS koruması)', async () => {
    const request = makeAdminRequest('/api/admin/map-models', {
      session: false,
      // Content-Length yok: pre-body auth guard, formData() öncesi devreye
      // girmelidir. Gövde bilerek multipart parser için geçerli değildir;
      // guard çalışırsa parser bu gövdeye hiç dokunmaz.
      body: 'x'.repeat(2 * 1024 * 1024),
      headers: {
        'content-type': 'multipart/form-data; boundary=chunked-test',
      },
    });
    const formData = vi.spyOn(request, 'formData');

    const response = await uploadMapModel(request, ROUTE_CTX);

    expect(response.status).toBe(401);
    expect(formData).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('oturumsuz istek cityId geçerli/geçersiz ayrımı olmaksızın tek tip 401 (F-4)', async () => {
    // Geçerli cityId (DB'de VAR olsa bile) → 401; DB'ye dokunulmaz.
    const formValid = await validFormWithRealPoster();
    const responseValid = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form: formValid, session: false }),
      ROUTE_CTX,
    );
    expect(responseValid.status).toBe(401);

    // Geçersiz cityId → 401 (400 DEĞİL — auth alan doğrulamadan ÖNCE).
    const formInvalid = await validFormWithRealPoster();
    formInvalid.delete('cityId');
    formInvalid.append('cityId', 'not-an-uuid');
    const responseInvalid = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form: formInvalid, session: false }),
      ROUTE_CTX,
    );
    expect(responseInvalid.status).toBe(401);

    // Var olmayan şehir → 401 (404 DEĞİL — varlık varlığı sızdırılmaz).
    cityFindUnique.mockResolvedValue(null as never);
    const formMissing = await validFormWithRealPoster();
    const responseMissing = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form: formMissing, session: false }),
      ROUTE_CTX,
    );
    expect(responseMissing.status).toBe(401);

    // Faz 1 auth DB dokunuşundan ÖNCE: şehir/site sorgusu hiç çalışmaz.
    expect(cityFindUnique).not.toHaveBeenCalled();
    expect(siteFindUnique).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('bilinmeyen form alanı → 400 (mass-assignment kapalı)', async () => {
    const form = await validFormWithRealPoster({ isAdmin: 'true' });
    const response = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });

  it('translation alanında geçersiz dil anahtarı → 400 (kanonik whitelist)', async () => {
    const form = await validFormWithRealPoster();
    form.delete('name');
    form.append('name', JSON.stringify({ de: 'Bizantinische Mauern' }));
    const response = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('minZoom > maxZoom → 400 (§7.6 aralık kontrolü)', async () => {
    const form = await validFormWithRealPoster({ minZoom: '18', maxZoom: '14' });
    const response = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { details?: { fields?: Array<{ field: string }> } } };
    expect(body.error.details?.fields?.[0]?.field).toBe('minZoom');
  });

  it('lat aralık dışı → 400 (WGS84)', async () => {
    const form = await validFormWithRealPoster({ lat: '999' });
    const response = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('geçersiz cityId → 400; var olmayan şehir → 404', async () => {
    const badForm = await validFormWithRealPoster();
    badForm.delete('cityId');
    badForm.append('cityId', 'not-an-uuid');
    const bad = await uploadMapModel(makeAdminRequest('/api/admin/map-models', { form: badForm }), ROUTE_CTX);
    expect(bad.status).toBe(400);

    cityFindUnique.mockResolvedValue(null as never);
    const form = await validFormWithRealPoster();
    const notFound = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form }),
      ROUTE_CTX,
    );
    expect(notFound.status).toBe(404);
  });

  it('başka şehrin sitesi → 404 (city-scoped bütünlük)', async () => {
    siteFindUnique.mockResolvedValue({
      id: 'site-1',
      cityId: 'other-city',
      deletedAt: null,
    } as never);
    const form = await validFormWithRealPoster({
      siteId: '22222222-2222-4222-8222-222222222222',
    });
    const response = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(404);
  });

  it('poster .exe → 400 VE model karantina dosyası geri alınır (rollback)', async () => {
    const form = validForm(); // sahte poster (1 KB rastgele) — .exe uzantılıyla değiştir
    form.delete('poster');
    form.append('poster', toFile(new TextEncoder().encode('MZ exe'), 'poster.exe', 'image/jpeg'));
    const response = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
    // Model dosyası karantinaya yazılmış ama poster reddi sonrası SİLİNMİŞ
    expect(storage.deleted.length).toBe(1);
    expect(storage.files.size).toBe(0);
  });

  it('upload rate limit aşımı → 429 + Retry-After (§8.5)', async () => {
    vi.stubEnv('RATE_LIMIT_ADMIN_UPLOAD_PER_MIN', '1');
    const form1 = await validFormWithRealPoster();
    const first = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form: form1 }),
      ROUTE_CTX,
    );
    expect(first.status).toBe(201);

    const form2 = await validFormWithRealPoster();
    const second = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form: form2 }),
      ROUTE_CTX,
    );
    expect(second.status).toBe(429);
    expect(second.headers.get('retry-after')).toBeTruthy();
    const body = (await second.json()) as { error: { code: string } };
    expect(body.error.code).toBe('RATE_LIMITED');
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'rate_limit_block', result: 'failure' }),
    );
  });

  it('content-length limit üstünde → 413 (parse ÖNCESİ)', async () => {
    const form = await validFormWithRealPoster();
    const response = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', {
        form,
        headers: { 'content-length': String(500 * 1024 * 1024) },
      }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(413);
  });

  it('multipart olmayan content-type → 415', async () => {
    const response = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', {
        body: JSON.stringify({}),
        headers: { 'content-type': 'application/json' },
      }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(415);
  });

  it('audit yazılamazsa kayıt + karantina dosyaları SİLİNİR (fail-closed)', async () => {
    // Pipeline file_upload audit'leri (model + poster) BAŞARILI; kaydın
    // CREATE audit'i BAŞARISIZ → kayıt + karantina dosyaları geri alınır.
    auditCreate
      .mockResolvedValueOnce({} as never)
      .mockResolvedValueOnce({} as never)
      .mockRejectedValue(new Error('audit db down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const form = await validFormWithRealPoster();

    const response = await uploadMapModel(
      makeAdminRequest('/api/admin/map-models', { form }),
      ROUTE_CTX,
    );

    expect(response.status).toBe(500);
    expect(create).toHaveBeenCalledTimes(1);
    expect(deleteModel).toHaveBeenCalledWith({ where: { id: 'mm-1' } });
    expect(storage.files.size).toBe(0);
    consoleSpy.mockRestore();
  });
});
