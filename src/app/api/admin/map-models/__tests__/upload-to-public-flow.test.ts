import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * §21.5 Upload — UÇTAN UCA yayın akışı (stateful sahte DB ile).
 *
 * Mevcut testler upload hattını, moderasyonu ve publish kapısını AYRI
 * doğruluyor; bu dosya DÖRT gerçek route handler'ı ZİNCİRLE çalıştırır:
 *
 *   POST /api/admin/map-models            (upload → karantina)
 *   POST /api/admin/media/map_model/{id}/approve   (moderasyon)
 *   POST /api/admin/media/map_model/{id}/publish   (publish-gate + promote)
 *   GET  /api/cities/iznik/map-models     (public görünürlük)
 *
 * Akış A (geçerli GLB): upload → quarantine → CLEAN → approve → publish →
 *   public API'de GÖRÜNÜR (CDN URL'leriyle).
 * Akış B (malware-positive): upload → karantinada KALIR → approve →
 *   publish REDDEDİLİR (409) → public API'de YOK.
 *
 * Sahte DB where semantiğini UYGULAR (published/CLEAN filtresi gerçek
 * Prisma davranışı gibi) — public görünürlük iddiası mock'ın "iyi niyetine"
 * kalmaz.
 */

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findUnique: vi.fn(), findFirst: vi.fn() },
    site: { findUnique: vi.fn() },
    mapModel3D: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), findMany: vi.fn() },
    adminSession: { findUnique: vi.fn(), update: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { POST as uploadMapModel } from '@/app/api/admin/map-models/route';
import { POST as approveMedia } from '@/app/api/admin/media/[type]/[id]/approve/route';
import { POST as publishMedia } from '@/app/api/admin/media/[type]/[id]/publish/route';
import { GET as publicMapModels } from '@/app/api/cities/[citySlug]/map-models/route';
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
import { buildSessionRecord, makeAdminGetRequest, makeAdminRequest, routeCtx } from '../../__tests__/helpers';

const cityFindUnique = vi.mocked(prisma.city.findUnique);
const cityFindFirst = vi.mocked(prisma.city.findFirst);
const create = vi.mocked(prisma.mapModel3D.create);
const modelFindUnique = vi.mocked(prisma.mapModel3D.findUnique);
const modelUpdate = vi.mocked(prisma.mapModel3D.update);
const modelFindMany = vi.mocked(prisma.mapModel3D.findMany);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);
const auditCreate = vi.mocked(prisma.auditLog.create);

const storage = new MemoryStorage();

const CITY_ID = '11111111-1111-4111-8111-111111111111';

const CITY = {
  id: CITY_ID,
  slug: 'iznik',
  name: { tr: 'İznik' },
  country: 'TR',
  centerLat: 40.44,
  centerLng: 29.72,
  defaultZoom: 15,
  boundingBox: { west: 29.6, south: 40.35, east: 29.8, north: 40.5 },
  supportedLangs: ['tr', 'en'],
  defaultLang: 'tr',
  coverImage: null,
  themeColor: null,
  publishedAt: new Date(),
};

// ───────────────────── Stateful sahte mapModel3D tablosu ─────────────────────

interface ModelRow {
  id: string;
  cityId: string;
  name: object;
  category: string;
  lat: number;
  lng: number;
  glbUrl: string;
  lowGlbUrl: string | null;
  posterUrl: string;
  fileChecksum: string | null;
  modelFileChecksum: string | null;
  posterFileChecksum: string | null;
  published: boolean;
  publishedAt: Date | null;
  malwareScanStatus: string;
  moderationStatus: string;
}

const rows = new Map<string, ModelRow>();
let nextId = 0;

/** findMany where semantiğini uygular: published + CLEAN + cityId. */
function applyPublicWhere(where: Record<string, unknown>): ModelRow[] {
  return Array.from(rows.values()).filter((row) => {
    if (where.published === true && row.published !== true) return false;
    if (where.malwareScanStatus === 'CLEAN' && row.malwareScanStatus !== 'CLEAN') {
      return false;
    }
    if (where.cityId !== undefined && row.cityId !== where.cityId) return false;
    return true;
  });
}

function installStatefulModelMocks(): void {
  create.mockImplementation((async (args: unknown) => {
    const { data } = args as { data: Record<string, unknown> };
    nextId += 1;
    // Geçerli UUID (moderasyon/publish route'ları validateUuid uygular).
    const id = `33333333-3333-4333-8333-${String(nextId).padStart(12, '0')}`;
    rows.set(id, {
      id,
      cityId: data.cityId as string,
      name: data.name as object,
      category: data.category as string,
      lat: data.lat as number,
      lng: data.lng as number,
      glbUrl: data.glbUrl as string,
      lowGlbUrl: (data.lowGlbUrl as string | undefined) ?? null,
      posterUrl: data.posterUrl as string,
      fileChecksum: (data.fileChecksum as string | undefined) ?? null,
      modelFileChecksum: (data.modelFileChecksum as string | undefined) ?? null,
      posterFileChecksum: (data.posterFileChecksum as string | undefined) ?? null,
      published: data.published as boolean,
      publishedAt: null,
      malwareScanStatus: data.malwareScanStatus as string,
      moderationStatus: data.moderationStatus as string,
    });
    return { id };
  }) as never);

  modelFindUnique.mockImplementation((async (args: unknown) => {
    const { where } = args as { where: { id: string } };
    return rows.get(where.id) ?? null;
  }) as never);

  modelUpdate.mockImplementation((async (args: unknown) => {
    const { where, data } = args as { where: { id: string }; data: Record<string, unknown> };
    const row = rows.get(where.id);
    if (!row) throw new Error('record not found');
    Object.assign(row, data);
    return { ...row };
  }) as never);

  modelFindMany.mockImplementation((async (args: unknown) => {
    const { where } = args as { where: Record<string, unknown> };
    return applyPublicWhere(where ?? {});
  }) as never);
}

// ───────────────────── İstek yardımcıları ─────────────────────

const GLB = buildGlb({ asset: { version: '2.0' } });

async function uploadForm(): Promise<FormData> {
  const form = new FormData();
  form.append('cityId', CITY_ID);
  form.append('name', JSON.stringify({ tr: 'Bizans Surları', en: 'Byzantine Walls' }));
  form.append('category', 'city_wall');
  form.append('lat', '40.4291');
  form.append('lng', '29.7211');
  form.append('model', toFile(GLB, 'wall.glb', 'model/gltf-binary'));
  form.append('poster', toFile(await buildJpeg(), 'poster.jpg', 'image/jpeg'));
  return form;
}

const upload = (form: FormData) =>
  uploadMapModel(
    makeAdminRequest('/api/admin/map-models', { form }),
    routeCtx({}),
  ) as Promise<Response>;

const approve = (id: string) =>
  approveMedia(
    makeAdminRequest(`/api/admin/media/map_model/${id}/approve`),
    routeCtx({ type: 'map_model', id }),
  ) as Promise<Response>;

const publish = (id: string) =>
  publishMedia(
    makeAdminRequest(`/api/admin/media/map_model/${id}/publish`),
    routeCtx({ type: 'map_model', id }),
  ) as Promise<Response>;

const publicList = () =>
  publicMapModels(makeAdminGetRequest('/api/cities/iznik/map-models'), {
    params: Promise.resolve({ citySlug: 'iznik' }),
  }) as Promise<Response>;

async function publicModelNames(): Promise<string[]> {
  const response = await publicList();
  expect(response.status).toBe(200);
  const body = (await response.json()) as { models: Array<{ name: object }> };
  return body.models.map((m) => JSON.stringify(m.name));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.example.test');
  resetRateLimitStoreForTests();
  rows.clear();
  nextId = 0;
  storage.files.clear();
  storage.promoted.length = 0;
  storage.deleted.length = 0;
  setUploadStorageForTests(storage);
  setMalwareScannerForTests(makeScanner('CLEAN'));
  auditCreate.mockResolvedValue({} as never);
  sessionFindUnique.mockResolvedValue(buildSessionRecord() as never);
  sessionUpdate.mockResolvedValue({} as never);
  cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
  cityFindUnique.mockResolvedValue({ id: CITY_ID } as never);
  cityFindFirst.mockResolvedValue(CITY as never);
  installStatefulModelMocks();
});
afterEach(() => {
  vi.unstubAllEnvs();
  setUploadStorageForTests(undefined);
  setMalwareScannerForTests(undefined);
});

// ───────────────────── Akış A: geçerli GLB ─────────────────────

describe('§21.5 Akış A: geçerli GLB upload → quarantine → CLEAN → approve → publish → public', () => {
  it('tam zincir: public API yalnız publish sonrası ve CDN URL ile görür', async () => {
    // 1. Upload → 201; kayıt PENDING + karantina referanslı; public'te YOK.
    const uploaded = await upload(await uploadForm());
    expect(uploaded.status).toBe(201);
    const uploadBody = (await uploaded.json()) as {
      id: string;
      status: string;
      malwareScanStatus: string;
      moderationStatus: string;
      published: boolean;
    };
    expect(uploadBody.status).toBe('quarantined');
    expect(uploadBody.malwareScanStatus).toBe('CLEAN');
    expect(uploadBody.moderationStatus).toBe('PENDING');
    expect(uploadBody.published).toBe(false);

    const row = rows.get(uploadBody.id)!;
    const stored = create.mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(stored.data.fileChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.data.modelFileChecksum).toBe(stored.data.fileChecksum);
    expect(stored.data.posterFileChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.data.lowModelFileChecksum).toBeUndefined();
    expect(row.glbUrl).toMatch(/^quarantine:\/\//);
    expect(storage.files.size).toBe(2); // model + poster karantinada

    // Public API: henüz GÖRÜNMEZ (published=false).
    expect(await publicModelNames()).toHaveLength(0);

    // 2. Approve → moderasyon APPROVED (publish DEĞİL).
    const approved = await approve(uploadBody.id);
    expect(approved.status).toBe(200);
    expect(rows.get(uploadBody.id)!.moderationStatus).toBe('APPROVED');
    expect(rows.get(uploadBody.id)!.published).toBe(false);
    expect(await publicModelNames()).toHaveLength(0); // hâlâ GÖRÜNMEZ

    // 3. Publish → 200; karantina → public CDN promote.
    const published = await publish(uploadBody.id);
    expect(published.status).toBe(200);
    expect(storage.promoted.length).toBe(2);
    expect(rows.get(uploadBody.id)!.glbUrl).toMatch(
      /^https:\/\/cdn\.example\.test\/media\//,
    );

    // 4. Public API: artık GÖRÜNÜR.
    const names = await publicModelNames();
    expect(names).toHaveLength(1);
    expect(names[0]).toContain('Bizans Surları');

    // Yayın audit zinciri: create + update(moderasyon) + publish.
    const actions = auditCreate.mock.calls.map(
      (c) => (c[0].data as { action: string }).action,
    );
    expect(actions).toContain('create');
    expect(actions).toContain('update');
    expect(actions).toContain('publish');
  });
});

// ───────────────────── Akış B: malware-positive ─────────────────────

describe('§21.5 Akış B: malware-positive GLB — karantinadan çıkamaz, public\'te YOK', () => {
  it('upload "başarılı" ama INFECTED; approve geçse de publish 409; public YOK', async () => {
    setMalwareScannerForTests(makeScanner('INFECTED'));

    // 1. Upload → 201 (karantinaya alındı) ama scan INFECTED.
    const uploaded = await upload(await uploadForm());
    expect(uploaded.status).toBe(201);
    const uploadBody = (await uploaded.json()) as { id: string; malwareScanStatus: string };
    expect(uploadBody.malwareScanStatus).toBe('INFECTED');

    // Dosya karantinada KALIR (inceleme için silinmez — §10.4).
    expect(storage.files.size).toBe(2);
    expect(storage.deleted).toHaveLength(0);

    // 2. Moderasyon onayı ayrı kapı — APPROVED olabilir.
    const approved = await approve(uploadBody.id);
    expect(approved.status).toBe(200);

    // 3. Publish → 409 PUBLISH_BLOCKED (scan CLEAN DEĞİL).
    const publishAttempt = await publish(uploadBody.id);
    expect(publishAttempt.status).toBe(409);
    const errorBody = (await publishAttempt.json()) as { error: { code: string } };
    expect(errorBody.error.code).toBe('PUBLISH_BLOCKED');
    expect(rows.get(uploadBody.id)!.published).toBe(false);
    expect(storage.promoted).toHaveLength(0); // CDN'ye HİÇBİRŞEY çıkmadı

    // 4. Public API'de YOK.
    expect(await publicModelNames()).toHaveLength(0);

    // Yayın denemesi güvenlik olayı olarak audit'lendi.
    const publishAudits = auditCreate.mock.calls
      .map((c) => c[0].data as { action: string; result: string })
      .filter((d) => d.action === 'publish');
    expect(publishAudits).toContainEqual(
      expect.objectContaining({ action: 'publish', result: 'failure' }),
    );
  });

  it('savunma derinliği: published=true YAZILSA BİLE INFECTED kayıt public where ELER', async () => {
    // Simülasyon: veri bozulması/sosyal mühendislik ile INFECTED kayıt
    // published=true olmuş olsun — kanonik publishedMapModelsWhere yine de
    // public API'den ELEMELİDİR (§10.4 sorgu katmanı savunması).
    rows.set('mm-infected', {
      id: 'mm-infected',
      cityId: CITY_ID,
      name: { tr: 'Zararlı Model' },
      category: 'city_wall',
      lat: 40.4291,
      lng: 29.7211,
      glbUrl: 'https://cdn.example.test/media/evil.glb',
      lowGlbUrl: null,
       posterUrl: 'https://cdn.example.test/media/evil.jpg',
       fileChecksum: 'a'.repeat(64),
       modelFileChecksum: 'a'.repeat(64),
       posterFileChecksum: 'a'.repeat(64),
      published: true,
      publishedAt: new Date(),
      malwareScanStatus: 'INFECTED',
      moderationStatus: 'APPROVED',
    });
    rows.set('mm-clean', {
      id: 'mm-clean',
      cityId: CITY_ID,
      name: { tr: 'Temiz Model' },
      category: 'city_wall',
      lat: 40.4292,
      lng: 29.7212,
      glbUrl: 'https://cdn.example.test/media/clean.glb',
      lowGlbUrl: null,
       posterUrl: 'https://cdn.example.test/media/clean.jpg',
       fileChecksum: 'a'.repeat(64),
       modelFileChecksum: 'a'.repeat(64),
       posterFileChecksum: 'a'.repeat(64),
      published: true,
      publishedAt: new Date(),
      malwareScanStatus: 'CLEAN',
      moderationStatus: 'APPROVED',
    });

    const names = await publicModelNames();
    expect(names).toHaveLength(1);
    expect(names[0]).toContain('Temiz Model');
  });
});
