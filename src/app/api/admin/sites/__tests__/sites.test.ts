import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    site: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    city: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    adminSession: { findUnique: vi.fn(), update: vi.fn() },
    adminUserCityAccess: { findUnique: vi.fn(), findMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { GET as listSites, POST as createSite } from '@/app/api/admin/sites/route';
import {
  GET as getSite,
  PATCH as patchSite,
  DELETE as deleteSite,
} from '@/app/api/admin/sites/[id]/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import {
  buildSessionRecord,
  makeAdminGetRequest,
  makeAdminRequest,
  routeCtx,
} from '../../__tests__/helpers';

const siteFindUnique = vi.mocked(prisma.site.findUnique);
const siteFindMany = vi.mocked(prisma.site.findMany);
const siteCount = vi.mocked(prisma.site.count);
const siteCreate = vi.mocked(prisma.site.create);
const siteUpdate = vi.mocked(prisma.site.update);
const siteDelete = vi.mocked(prisma.site.delete);
const cityFindUnique = vi.mocked(prisma.city.findUnique);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);
const accessFindMany = vi.mocked(prisma.adminUserCityAccess.findMany);
const auditCreate = vi.mocked(prisma.auditLog.create);

const CITY_ID = '11111111-1111-4111-8111-111111111111';
const SITE_ID = '22222222-2222-4222-8222-222222222222';

const CITY_BBOX = { west: 29.6, south: 40.35, east: 29.8, north: 40.5 };

function cityRecord() {
  return { id: CITY_ID, slug: 'iznik', boundingBox: CITY_BBOX };
}

function siteRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: SITE_ID,
    cityId: CITY_ID,
    slug: 'ayasofya',
    name: { tr: 'Ayasofya', en: 'Hagia Sophia' },
    alternativeNames: [],
    category: 'mosque',
    periods: ['ottoman'],
    shortDescription: { tr: 'Kısa' } as object,
    longDescription: null,
    story: null,
    childDescription: null,
    lat: 40.44,
    lng: 29.72,
    address: null,
    visitDurationMin: null,
    openingHours: null,
    accessibility: null,
    restorationStatus: 'NONE',
    priority: 0,
    featured: false,
    published: false,
    publishedAt: null,
    metaTitle: null,
    metaDescription: null,
    coverImage: null,
    gallery: [],
    deletedAt: null,
    ...overrides,
  };
}

function validCreateBody(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    cityId: CITY_ID,
    slug: 'yeni-eser',
    name: { tr: 'Yeni Eser', en: 'New Site' },
    category: 'mosque',
    lat: 40.44,
    lng: 29.72,
    ...overrides,
  });
}

const auditEntries = () =>
  auditCreate.mock.calls.map((c) => c[0].data as { action: string; result: string; entityType: string; afterData?: Record<string, unknown> });

const ID_CTX = routeCtx({ id: SITE_ID });

describe('GET/POST /api/admin/sites (spec §8.4, §5.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'CONTENT_ADMIN' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    accessFindMany.mockResolvedValue([{ cityId: CITY_ID }] as never);
    cityFindUnique.mockResolvedValue(cityRecord() as never);
    siteFindUnique.mockResolvedValue(null as never);
    siteFindMany.mockResolvedValue([siteRecord()] as never);
    siteCount.mockResolvedValue(1 as never);
    siteCreate.mockResolvedValue({ id: 'site-new', slug: 'yeni-eser' } as never);
    siteUpdate.mockResolvedValue({} as never);
    siteDelete.mockResolvedValue({} as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('GET: CONTENT_ADMIN listeyi görür + cityAccess kapsamı uygulanır', async () => {
    const response = await listSites(makeAdminGetRequest('/api/admin/sites'), routeCtx({}));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { sites: unknown[]; pagination: { total: number } };
    expect(body.sites).toHaveLength(1);
    expect(body.pagination.total).toBe(1);
    const where = siteFindMany.mock.calls[0]![0]!.where as Record<string, unknown>;
    expect(where.deletedAt).toBeNull(); // soft-delete edilmişler listede yok
  });

  it('GET: §21.2 SPONSOR_MANAGER sites 403 (tarihi içerik yalıtımı)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SPONSOR_MANAGER' }) as never);
    const response = await listSites(makeAdminGetRequest('/api/admin/sites'), routeCtx({}));
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('GET: oturumsuz → 401', async () => {
    const response = await listSites(
      makeAdminGetRequest('/api/admin/sites', { session: false }),
      routeCtx({}),
    );
    expect(response.status).toBe(401);
  });

  it('GET: erişim dışı explicit cityId → 403 FORBIDDEN_CITY', async () => {
    const response = await listSites(
      makeAdminGetRequest(`/api/admin/sites?cityId=99999999-9999-4999-8999-999999999999`),
      routeCtx({}),
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN_CITY');
  });

  it('POST: geçerli gövde → 201 + create audit', async () => {
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(201);
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'create', entityType: 'site', result: 'success' }),
    );
  });

  it('POST: VIEWER mutasyon → 403 (§21.2)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'VIEWER' }) as never);
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(403);
    expect(siteCreate).not.toHaveBeenCalled();
  });

  it('POST: SPONSOR_MANAGER → 403 (tarihi eser DEĞİŞTİREMEZ — §21.2)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'SPONSOR_MANAGER' }) as never);
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(403);
    expect(siteCreate).not.toHaveBeenCalled();
  });

  it('POST: oturumsuz → 401', async () => {
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody(),
        session: false,
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(401);
  });

  it('POST: CSRF yok → 403', async () => {
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody(),
        csrf: 'missing',
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(403);
  });

  it('POST: cityAccess dışı şehir → 403 FORBIDDEN_CITY', async () => {
    cityAccessFindUnique.mockResolvedValue(null as never);
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(403);
    expect(siteCreate).not.toHaveBeenCalled();
  });

  it('POST: geçersiz slug → 400', async () => {
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody({ slug: 'Invalid Slug!' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: şehir içinde slug çakışması → 409', async () => {
    siteFindUnique.mockResolvedValue({ id: 'existing' } as never);
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(409);
  });

  it('POST: §5.4 bbox dışı konum + gerekçe YOK → 400', async () => {
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody({ lat: 41.0, lng: 30.0 }), // bbox dışı
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { details: { fields: Array<{ field: string }> } } };
    expect(body.error.details.fields[0]!.field).toBe('locationOverrideReason');
  });

  it('POST: §5.4 bbox dışı konum + gerekçe → 201; gerekçe AUDIT′te', async () => {
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody({
          lat: 41.0,
          lng: 30.0,
          locationOverrideReason: 'Saha doğrulaması: gerçek konum bbox dışında.',
        }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(201);
    const body = (await response.json()) as { warnings: string[] };
    expect(body.warnings).toContain('locationOutsideBoundingBox');
    const createAudit = auditEntries().find((entry) => entry.action === 'create');
    expect(createAudit?.afterData?.locationOverrideReason).toBe(
      'Saha doğrulaması: gerçek konum bbox dışında.',
    );
  });

  it('POST: javascript: coverImage → 400 (§9.5)', async () => {
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody({ coverImage: 'javascript:alert(1)' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: whitelist dışı çeviri dili → 400 (i18n-content-security)', async () => {
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody({ name: { de: 'Neue Seite' } }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: bilinmeyen alan → 400 (§8.5)', async () => {
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody({ secretField: 'x' }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(400);
  });

  it('POST: published=true EDITOR tarafından → 403 (§5.2 publish ayrı yetki)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody({ published: true }),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(403);
    expect(siteCreate).not.toHaveBeenCalled();
  });

  it('POST: audit yazılamazsa kayıt SİLİNİR (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await createSite(
      makeAdminRequest('/api/admin/sites', {
        body: validCreateBody(),
        headers: { 'content-type': 'application/json' },
      }),
      routeCtx({}),
    );
    expect(response.status).toBe(500);
    expect(siteDelete).toHaveBeenCalledWith({ where: { id: 'site-new' } });
    consoleSpy.mockRestore();
  });
});

describe('GET/PATCH/DELETE /api/admin/sites/{id} (spec §8.4, §5.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'CONTENT_ADMIN' }) as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    siteFindUnique.mockResolvedValue(siteRecord() as never);
    cityFindUnique.mockResolvedValue(cityRecord() as never);
    siteUpdate.mockResolvedValue({} as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('GET: kayıt döner', async () => {
    const response = await getSite(makeAdminGetRequest(`/api/admin/sites/${SITE_ID}`), ID_CTX);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { site: { slug: string } };
    expect(body.site.slug).toBe('ayasofya');
  });

  it('GET: soft-delete edilmiş eser → 404', async () => {
    siteFindUnique.mockResolvedValue(siteRecord({ deletedAt: new Date() }) as never);
    const response = await getSite(makeAdminGetRequest(`/api/admin/sites/${SITE_ID}`), ID_CTX);
    expect(response.status).toBe(404);
  });

  it('PATCH: TRANSLATOR yalnızca çeviri alanı → 200 + update audit', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'TRANSLATOR' }) as never);
    const response = await patchSite(
      makeAdminRequest(`/api/admin/sites/${SITE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: { tr: 'Ayasofya Müzesi', en: 'Hagia Sophia Museum' } }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(200);
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'update', entityType: 'site', result: 'success' }),
    );
  });

  it('PATCH: §21.2 TRANSLATOR lat dokunarsa → 403 + failed_authorization audit', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'TRANSLATOR' }) as never);
    const response = await patchSite(
      makeAdminRequest(`/api/admin/sites/${SITE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ lat: 40.45 }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(403);
    expect(siteUpdate).not.toHaveBeenCalled();
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'failed_authorization', result: 'failure' }),
    );
  });

  it('PATCH: §21.2 EDITOR publish edemez → 403', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const response = await patchSite(
      makeAdminRequest(`/api/admin/sites/${SITE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ published: true }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(403);
    expect(siteUpdate).not.toHaveBeenCalled();
  });

  it('PATCH: CONTENT_ADMIN publish → PUBLISH audit', async () => {
    const response = await patchSite(
      makeAdminRequest(`/api/admin/sites/${SITE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ published: true }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(200);
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'publish', entityType: 'site', result: 'success' }),
    );
  });

  it('PATCH: bbox dışına konum taşıma + gerekçe YOK → 400', async () => {
    const response = await patchSite(
      makeAdminRequest(`/api/admin/sites/${SITE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ lat: 41.0 }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('PATCH: bbox dışına konum taşıma + gerekçe → 200; audit′te gerekçe', async () => {
    const response = await patchSite(
      makeAdminRequest(`/api/admin/sites/${SITE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({
          lat: 41.0,
          locationOverrideReason: 'Jeodezik ölçüm güncellemesi gerekti.',
        }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(200);
    const updateAudit = auditEntries().find((entry) => entry.action === 'update');
    expect(updateAudit?.afterData?.locationOverrideReason).toBe(
      'Jeodezik ölçüm güncellemesi gerekti.',
    );
  });

  it('PATCH: slug çakışması → 409', async () => {
    siteFindUnique
      .mockResolvedValueOnce(siteRecord() as never) // loadSite
      .mockResolvedValueOnce({ id: 'other-site' } as never); // clash
    const response = await patchSite(
      makeAdminRequest(`/api/admin/sites/${SITE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'baska-eser' }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(409);
  });

  it('PATCH: data: coverImage → 400 (şema reddi)', async () => {
    const response = await patchSite(
      makeAdminRequest(`/api/admin/sites/${SITE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ coverImage: 'data:text/html;base64,PHNjcmlwdD4=' }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('PATCH: bilinmeyen alan → 400', async () => {
    const response = await patchSite(
      makeAdminRequest(`/api/admin/sites/${SITE_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ hackerField: true }),
        headers: { 'content-type': 'application/json' },
      }),
      ID_CTX,
    );
    expect(response.status).toBe(400);
  });

  it('DELETE: EDITOR silemez → 403 (§5.1)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const response = await deleteSite(
      makeAdminRequest(`/api/admin/sites/${SITE_ID}`, { method: 'DELETE', body: '' }),
      ID_CTX,
    );
    expect(response.status).toBe(403);
    expect(siteUpdate).not.toHaveBeenCalled();
  });

  it('DELETE: SOFT DELETE — deletedAt + unpublished + delete audit (§5.4)', async () => {
    const response = await deleteSite(
      makeAdminRequest(`/api/admin/sites/${SITE_ID}`, { method: 'DELETE', body: '' }),
      ID_CTX,
    );
    expect(response.status).toBe(200);
    const data = siteUpdate.mock.calls[0]![0]!.data as Record<string, unknown>;
    expect(data.deletedAt).toBeInstanceOf(Date);
    expect(data.published).toBe(false);
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'delete', entityType: 'site', result: 'success' }),
    );
  });

  it('DELETE: audit başarısız → soft-delete rollback (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await deleteSite(
      makeAdminRequest(`/api/admin/sites/${SITE_ID}`, { method: 'DELETE', body: '' }),
      ID_CTX,
    );
    expect(response.status).toBe(500);
    expect(siteUpdate).toHaveBeenCalledTimes(2);
    const rollback = siteUpdate.mock.calls[1]![0]!.data as Record<string, unknown>;
    expect(rollback.deletedAt).toBeNull();
    consoleSpy.mockRestore();
  });
});
