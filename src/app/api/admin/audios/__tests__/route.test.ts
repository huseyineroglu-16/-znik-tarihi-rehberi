import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findUnique: vi.fn() },
    site: { findUnique: vi.fn() },
    audio: { create: vi.fn(), delete: vi.fn() },
    adminSession: { findUnique: vi.fn(), update: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { POST as uploadAudio } from '@/app/api/admin/audios/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import { setMalwareScannerForTests } from '@/lib/upload/malware-scan';
import { setUploadStorageForTests } from '@/lib/upload/storage';
import {
  MemoryStorage,
  buildMp3WithId3,
  buildWav,
  makeScanner,
  toFile,
} from '@/lib/upload/__tests__/helpers';
import { buildSessionRecord, makeAdminRequest, routeCtx } from '../../__tests__/helpers';

const cityFindUnique = vi.mocked(prisma.city.findUnique);
const siteFindUnique = vi.mocked(prisma.site.findUnique);
const create = vi.mocked(prisma.audio.create);
const deleteAudio = vi.mocked(prisma.audio.delete);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);
const auditCreate = vi.mocked(prisma.auditLog.create);

const storage = new MemoryStorage();
const ROUTE_CTX = routeCtx({});

const WAV = buildWav(2); // 2 saniye — süre SUNUCU tarafında ölçülür

function validForm(overrides: Record<string, string | File> = {}): FormData {
  const form = new FormData();
  form.append('cityId', '11111111-1111-4111-8111-111111111111');
  form.append('lang', 'tr');
  form.append('type', 'audio_guide');
  form.append('title', JSON.stringify({ tr: 'Ayasofya Rehberi', en: 'Hagia Sophia Guide' }));
  form.append('audio', toFile(WAV, 'guide.wav', 'audio/wav'));
  for (const [key, value] of Object.entries(overrides)) {
    form.delete(key);
    form.append(key, value);
  }
  return form;
}

const auditActions = () =>
  auditCreate.mock.calls.map((c) => c[0].data as { action: string; result: string });

describe('POST /api/admin/audios (spec §7.7, §10.6, §8.5)', () => {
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
    create.mockResolvedValue({ id: 'audio-1' } as never);
    deleteAudio.mockResolvedValue({} as never);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    setUploadStorageForTests(undefined);
    setMalwareScannerForTests(undefined);
  });

  it('geçerli yükleme → 201; durationSec SUNUCU tarafında ölçülmüş', async () => {
    const response = await uploadAudio(
      makeAdminRequest('/api/admin/audios', { form: validForm() }),
      ROUTE_CTX,
    );

    expect(response.status).toBe(201);
    const body = (await response.json()) as { durationSec: number; published: boolean };
    expect(body.durationSec).toBe(2); // istemci beyanı yok — dosyadan ölçüldü
    expect(body.published).toBe(false);

    const data = create.mock.calls[0]![0].data as Record<string, unknown>;
    expect(data.lang).toBe('tr');
    expect(data.type).toBe('AUDIO_GUIDE');
    expect(data.url).toMatch(/^quarantine:\/\/\d{4}\/[0-9a-f-]+\.wav$/);
    expect(data.moderationStatus).toBe('PENDING');
    expect(data.published).toBe(false);
    expect(data.fileChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(auditActions()).toContainEqual(
      expect.objectContaining({ action: 'create', entityType: 'audio', result: 'success' }),
    );
  });

  it('transcript sanitize: kontrol karakterleri düşer, düz metin kalır (§7.7/§10.6)', async () => {
    const transcript = JSON.stringify({
      tr: 'Merhaba\u0007\u0000dünya <script>alert(1)</script>',
      en: 'Hello\u0008world',
    });
    const response = await uploadAudio(
      makeAdminRequest('/api/admin/audios', { form: validForm({ transcript }) }),
      ROUTE_CTX,
    );

    expect(response.status).toBe(201);
    const data = create.mock.calls[0]![0].data as { transcript: Record<string, string> };
    // Kontrol karakterleri temizlendi; HTML etiketleri DÜZ METİN olarak kaldı
    // (storage düz metin; render katmanı escape eder — i18n-content-security)
    expect(data.transcript.tr).toBe('Merhabadünya <script>alert(1)</script>');
    expect(data.transcript.en).toBe('Helloworld');
  });

  it('geçersiz lang → 400 (kanonik dil whitelist: tr|en)', async () => {
    const response = await uploadAudio(
      makeAdminRequest('/api/admin/audios', { form: validForm({ lang: 'de' }) }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { details?: { fields?: Array<{ field: string }> } } };
    expect(body.error.details?.fields?.[0]?.field).toBe('lang');
  });

  it('geçersiz type → 400 (§7.7 type whitelist)', async () => {
    const response = await uploadAudio(
      makeAdminRequest('/api/admin/audios', { form: validForm({ type: 'podcast' }) }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { details?: { fields?: Array<{ field: string }> } } };
    expect(body.error.details?.fields?.[0]?.field).toBe('type');
  });

  it('title translation geçersiz (boş obje) → 400', async () => {
    const response = await uploadAudio(
      makeAdminRequest('/api/admin/audios', {
        form: validForm({ title: JSON.stringify({}) }),
      }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('transcript geçersiz JSON → 400', async () => {
    const response = await uploadAudio(
      makeAdminRequest('/api/admin/audios', {
        form: validForm({ transcript: 'not-json' }),
      }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('audio dosyası eksik → 400', async () => {
    const form = validForm();
    form.delete('audio');
    const response = await uploadAudio(makeAdminRequest('/api/admin/audios', { form }), ROUTE_CTX);
    expect(response.status).toBe(400);
  });

  it("MP3: ID3 metadata sanitize edilir, süre frame'lerden ölçülür", async () => {
    const mp3 = buildMp3WithId3('Normal baslik', 40); // ~1 sn
    const response = await uploadAudio(
      makeAdminRequest('/api/admin/audios', {
        form: validForm({ audio: toFile(mp3, 'guide.mp3', 'audio/mpeg') }),
      }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(201);
    const data = create.mock.calls[0]![0].data as { url: string };
    const stored = storage.files.get(data.url.replace('quarantine://', ''))!.data;
    expect(Buffer.from(stored).toString('latin1')).not.toContain('ID3');
    expect(Buffer.from(stored).toString('latin1')).not.toContain('Normal baslik');
  });

  it('EDITOR rolü → 403 FORBIDDEN_ROLE', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const response = await uploadAudio(
      makeAdminRequest('/api/admin/audios', { form: validForm() }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN_ROLE');
    expect(create).not.toHaveBeenCalled();
  });

  it('cityAccess dışı → 403 FORBIDDEN_CITY', async () => {
    cityAccessFindUnique.mockResolvedValue(null as never);
    const response = await uploadAudio(
      makeAdminRequest('/api/admin/audios', { form: validForm() }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN_CITY');
  });

  it('CSRF yok → 403', async () => {
    const response = await uploadAudio(
      makeAdminRequest('/api/admin/audios', { form: validForm(), csrf: 'missing' }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(403);
    expect(create).not.toHaveBeenCalled();
  });

  it('oturumsuz istek cityId geçerli/geçersiz ayrımı olmaksızın tek tip 401 (F-4)', async () => {
    // Geçerli cityId (DB'de VAR olsa bile) → 401; DB'ye dokunulmaz.
    const responseValid = await uploadAudio(
      makeAdminRequest('/api/admin/audios', { form: validForm(), session: false }),
      ROUTE_CTX,
    );
    expect(responseValid.status).toBe(401);

    // Geçersiz cityId → 401 (400 DEĞİL — auth alan doğrulamadan ÖNCE).
    const responseInvalid = await uploadAudio(
      makeAdminRequest('/api/admin/audios', {
        form: validForm({ cityId: 'not-an-uuid' }),
        session: false,
      }),
      ROUTE_CTX,
    );
    expect(responseInvalid.status).toBe(401);

    // Var olmayan şehir → 401 (404 DEĞİL — varlık varlığı sızdırılmaz).
    cityFindUnique.mockResolvedValue(null as never);
    const responseMissing = await uploadAudio(
      makeAdminRequest('/api/admin/audios', { form: validForm(), session: false }),
      ROUTE_CTX,
    );
    expect(responseMissing.status).toBe(401);

    // Faz 1 auth DB dokunuşundan ÖNCE: şehir/site sorgusu hiç çalışmaz.
    expect(cityFindUnique).not.toHaveBeenCalled();
    expect(siteFindUnique).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('bilinmeyen form alanı → 400', async () => {
    const response = await uploadAudio(
      makeAdminRequest('/api/admin/audios', { form: validForm({ published: 'true' }) }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('audio süre limiti aşımı → 400 INVALID_FILE (§10.3)', async () => {
    vi.stubEnv('UPLOAD_MAX_AUDIO_DURATION_SEC', '1');
    const longWav = buildWav(5); // 5 sn > 1 sn limit
    const response = await uploadAudio(
      makeAdminRequest('/api/admin/audios', {
        form: validForm({ audio: toFile(longWav, 'long.wav', 'audio/wav') }),
      }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('INVALID_FILE');
    expect(storage.files.size).toBe(0);
  });

  it('audit yazılamazsa kayıt + karantina dosyası SİLİNİR (fail-closed)', async () => {
    // Pipeline file_upload audit BAŞARILI; CREATE audit BAŞARISIZ.
    auditCreate
      .mockResolvedValueOnce({} as never)
      .mockRejectedValue(new Error('audit db down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await uploadAudio(
      makeAdminRequest('/api/admin/audios', { form: validForm() }),
      ROUTE_CTX,
    );

    expect(response.status).toBe(500);
    expect(create).toHaveBeenCalledTimes(1);
    expect(deleteAudio).toHaveBeenCalledWith({ where: { id: 'audio-1' } });
    expect(storage.files.size).toBe(0);
    consoleSpy.mockRestore();
  });
});
