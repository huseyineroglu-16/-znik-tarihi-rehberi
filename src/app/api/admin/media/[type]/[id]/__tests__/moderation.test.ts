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
import { POST as approve } from '@/app/api/admin/media/[type]/[id]/approve/route';
import { POST as reject } from '@/app/api/admin/media/[type]/[id]/reject/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';
import { buildSessionRecord, makeAdminRequest, routeCtx } from '../../../../__tests__/helpers';

const audioFindUnique = vi.mocked(prisma.audio.findUnique);
const audioUpdate = vi.mocked(prisma.audio.update);
const sessionFindUnique = vi.mocked(prisma.adminSession.findUnique);
const sessionUpdate = vi.mocked(prisma.adminSession.update);
const cityAccessFindUnique = vi.mocked(prisma.adminUserCityAccess.findUnique);
const auditCreate = vi.mocked(prisma.auditLog.create);

const AUDIO_ID = '44444444-4444-4444-8444-444444444444';
const CITY_ID = '11111111-1111-4111-8111-111111111111';

function audioRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: AUDIO_ID,
    cityId: CITY_ID,
    published: false,
    publishedAt: null,
    malwareScanStatus: 'PENDING',
    moderationStatus: 'PENDING',
    url: 'quarantine://2026/audio.mp3',
    ...overrides,
  };
}

const auditEntries = () =>
  auditCreate.mock.calls.map((c) => c[0].data as { action: string; result: string; entityType: string });

const CTX = routeCtx({ type: 'audio', id: AUDIO_ID });

describe('POST /api/admin/media/[type]/[id]/approve|reject (spec §10.4, §5.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimitStoreForTests();
    auditCreate.mockResolvedValue({} as never);
    sessionFindUnique.mockResolvedValue(buildSessionRecord() as never);
    sessionUpdate.mockResolvedValue({} as never);
    cityAccessFindUnique.mockResolvedValue({ cityId: CITY_ID } as never);
    audioFindUnique.mockResolvedValue(audioRecord() as never);
    audioUpdate.mockResolvedValue({} as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('approve: PENDING → APPROVED + update audit; published DOKUNULMAZ', async () => {
    const response = await approve(
      makeAdminRequest(`/api/admin/media/audio/${AUDIO_ID}/approve`),
      CTX,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { moderationStatus: string };
    expect(body.moderationStatus).toBe('APPROVED');

    const data = audioUpdate.mock.calls[0]![0]!.data as Record<string, unknown>;
    expect(data.moderationStatus).toBe('APPROVED');
    expect('published' in data).toBe(false); // approve YAYINLAMAZ (publish-gate ayrı)
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'update', entityType: 'audio', result: 'success' }),
    );
  });

  it('reject: PENDING → REJECTED + update audit', async () => {
    const response = await reject(
      makeAdminRequest(`/api/admin/media/audio/${AUDIO_ID}/reject`),
      CTX,
    );
    expect(response.status).toBe(200);
    const data = audioUpdate.mock.calls[0]![0]!.data as Record<string, unknown>;
    expect(data.moderationStatus).toBe('REJECTED');
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ action: 'update', entityType: 'audio', result: 'success' }),
    );
  });

  it('idempotent: zaten APPROVED kayıt → mutasyon/audit YOK', async () => {
    audioFindUnique.mockResolvedValue(audioRecord({ moderationStatus: 'APPROVED' }) as never);
    const response = await approve(
      makeAdminRequest(`/api/admin/media/audio/${AUDIO_ID}/approve`),
      CTX,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { alreadyApproved: boolean };
    expect(body.alreadyApproved).toBe(true);
    expect(audioUpdate).not.toHaveBeenCalled();
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it('REJECTED kayıt approve edilemez → 409 (yeniden yükleme akışı gerekir)', async () => {
    audioFindUnique.mockResolvedValue(audioRecord({ moderationStatus: 'REJECTED' }) as never);
    const response = await approve(
      makeAdminRequest(`/api/admin/media/audio/${AUDIO_ID}/approve`),
      CTX,
    );
    expect(response.status).toBe(409);
    expect(audioUpdate).not.toHaveBeenCalled();
  });

  it('QUARANTINED kayıt reject edilemez → 409', async () => {
    audioFindUnique.mockResolvedValue(audioRecord({ moderationStatus: 'QUARANTINED' }) as never);
    const response = await reject(
      makeAdminRequest(`/api/admin/media/audio/${AUDIO_ID}/reject`),
      CTX,
    );
    expect(response.status).toBe(409);
  });

  it('EDITOR moderasyon yapamaz → 403 (§5.2 separation of duties)', async () => {
    sessionFindUnique.mockResolvedValue(buildSessionRecord({ role: 'EDITOR' }) as never);
    const response = await approve(
      makeAdminRequest(`/api/admin/media/audio/${AUDIO_ID}/approve`),
      CTX,
    );
    expect(response.status).toBe(403);
    expect(audioUpdate).not.toHaveBeenCalled();
  });

  it('oturumsuz → 401', async () => {
    const response = await approve(
      makeAdminRequest(`/api/admin/media/audio/${AUDIO_ID}/approve`, { session: false }),
      CTX,
    );
    expect(response.status).toBe(401);
  });

  it('CSRF yok → 403', async () => {
    const response = await approve(
      makeAdminRequest(`/api/admin/media/audio/${AUDIO_ID}/approve`, { csrf: 'missing' }),
      CTX,
    );
    expect(response.status).toBe(403);
    expect(audioUpdate).not.toHaveBeenCalled();
  });

  it('cityAccess dışı → 403 FORBIDDEN_CITY', async () => {
    cityAccessFindUnique.mockResolvedValue(null as never);
    const response = await approve(
      makeAdminRequest(`/api/admin/media/audio/${AUDIO_ID}/approve`),
      CTX,
    );
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('FORBIDDEN_CITY');
  });

  it('geçersiz type param → 400', async () => {
    const response = await approve(
      makeAdminRequest(`/api/admin/media/video/${AUDIO_ID}/approve`),
      routeCtx({ type: 'video', id: AUDIO_ID }),
    );
    expect(response.status).toBe(400);
  });

  it('geçersiz id → 400', async () => {
    const response = await approve(
      makeAdminRequest('/api/admin/media/audio/not-a-uuid/approve'),
      routeCtx({ type: 'audio', id: 'not-a-uuid' }),
    );
    expect(response.status).toBe(400);
  });

  it('kayıt yok → 404 (varlık numarasyonu sızdırılmaz)', async () => {
    audioFindUnique.mockResolvedValue(null as never);
    const response = await reject(
      makeAdminRequest(`/api/admin/media/audio/${AUDIO_ID}/reject`),
      CTX,
    );
    expect(response.status).toBe(404);
  });

  it('audit yazılamazsa durum PENDING′e ROLLBACK (fail-closed)', async () => {
    auditCreate.mockRejectedValue(new Error('audit down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await approve(
      makeAdminRequest(`/api/admin/media/audio/${AUDIO_ID}/approve`),
      CTX,
    );
    expect(response.status).toBe(500);
    expect(audioUpdate).toHaveBeenCalledTimes(2);
    const rollback = audioUpdate.mock.calls[1]![0]!.data as Record<string, unknown>;
    expect(rollback.moderationStatus).toBe('PENDING');
    consoleSpy.mockRestore();
  });
});
