import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { ApiError } from '@/lib/api-security/safeError';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { validateCitySlug } from '@/lib/api-security/validate';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { processUpload } from '@/lib/upload/pipeline';
import { getUploadStorage } from '@/lib/upload/storage';
import { combineScanStatuses, quarantineRef } from '@/lib/upload/http';
import { assertTestCubeAccess } from '@/lib/dev/test-cube-access';
import {
  buildTestCubeGlb,
  buildTestPosterPng,
} from '@/lib/dev/test-cube-assets';

/**
 * POST /api/test-cube — DEV-ONLY uçtan uca 3D model akış testi.
 *
 * ⚠ BU ENDPOINT ÜRETİMDE/STAGING'DE YOKTUR: explicit test flag'i, local
 * loopback veya server-only test secret olmadan 404 döner.
 * Auth'suz DB/storage MUTASYONU yaptığı için yalnızca yerel geliştirmede
 * var olabilir — üretim yüzeyine ASLA açılmamalıdır.
 *
 * Akış (hiçbir güvenlik katmanı bypass EDİLMEZ):
 *  1. Procedural küp GLB + poster PNG üretilir (src/lib/dev/test-cube-assets)
 *  2. Kanonik upload pipeline: validate (magic bytes + parseGlb/sharp) →
 *     sanitize → checksum → quarantine → malware scan (§10.1–§10.4)
 *  3. MapModel3D kaydı PENDING + quarantine ref'leriyle oluşur
 *     (published=false → public API'de GÖRÜNMEZ)
 *  4. CREATE audit — yazılamazsa kayıt + karantina dosyaları SİLİNİR
 *     (fail-closed; admin route sözleşmesiyle aynı)
 *
 * Publish için ayrı endpoint: POST /api/test-cube/publish { id }.
 */

/** Dev-only aktör kimliği (audit izi; gerçek admin kullanıcı DEĞİL). */
const TEST_CUBE_ACTOR = 'test-cube-dev';

/** Varsayılan konum: İznik merkez (test küpü haritada görünsün). */
const DEFAULT_LAT = 40.42930078757143;
const DEFAULT_LNG = 29.720230088519322;

/** Opsiyonel sayı alanını sınırlı aralıkta doğrular (WGS84; §7.6). */
function parseOptionalCoordinate(
  value: unknown,
  field: 'lat' | 'lng',
  min: number,
  max: number,
  fallback: number,
): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field, reason: `${min}..${max} aralığında sayı olmalı` }] },
    });
  }
  return value;
}

export const POST = withApiHandler(
  {
    rateLimit: 'adminMutation',
    methods: ['POST'],
    preBodyGuard: assertTestCubeAccess,
  },
  async ({ body, requestContext }) => {
    const input = body ?? {};
    const citySlug = validateCitySlug(
      typeof input.citySlug === 'string' ? input.citySlug : 'iznik',
    );
    const lat = parseOptionalCoordinate(input.lat, 'lat', -90, 90, DEFAULT_LAT);
    const lng = parseOptionalCoordinate(input.lng, 'lng', -180, 180, DEFAULT_LNG);

    const city = await findPublishedCityBySlug(citySlug);
    if (!city) {
      throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    }

    // ---- Kanonik upload pipeline (bypass YOK) ----
    const modelResult = await processUpload({
      kind: 'model',
      data: buildTestCubeGlb(),
      originalFilename: 'test-cube.glb',
      actorId: TEST_CUBE_ACTOR,
      cityId: city.id,
      requestContext,
    });
    if (!modelResult.ok) throw modelResult.error;

    const posterResult = await processUpload({
      kind: 'poster',
      data: await buildTestPosterPng(),
      originalFilename: 'test-cube-poster.png',
      actorId: TEST_CUBE_ACTOR,
      cityId: city.id,
      requestContext,
    });
    if (!posterResult.ok) {
      await getUploadStorage().deleteQuarantine(modelResult.quarantineKey).catch(() => undefined);
      throw posterResult.error;
    }

    const scanStatus = combineScanStatuses([
      modelResult.scanStatus,
      posterResult.scanStatus,
    ]);

    // ---- Kayıt (PENDING + karantina referansları; public URL YOK) ----
    const created = await prisma.mapModel3D.create({
      data: {
        cityId: city.id,
        name: { tr: 'Test Küpü', en: 'Test Cube' },
        category: 'test',
        lat,
        lng,
        glbUrl: quarantineRef(modelResult.quarantineKey),
        posterUrl: quarantineRef(posterResult.quarantineKey),
        published: false,
        moderationStatus: 'PENDING',
        malwareScanStatus: scanStatus,
        malwareScanAt: modelResult.scannedAt,
        fileChecksum: modelResult.checksum,
        modelFileChecksum: modelResult.checksum,
        posterFileChecksum: posterResult.checksum,
        createdBy: TEST_CUBE_ACTOR,
      },
      select: { id: true },
    });

    // ---- CREATE audit (fail-closed) ----
    const audit = await writeAuditLog({
      actorId: TEST_CUBE_ACTOR,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'map_model',
      entityId: created.id,
      cityId: city.id,
      afterData: {
        source: 'test-cube',
        modelKey: modelResult.quarantineKey,
        posterKey: posterResult.quarantineKey,
        checksum: modelResult.checksum,
        posterChecksum: posterResult.checksum,
        malwareScanStatus: scanStatus,
      },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      await prisma.mapModel3D.delete({ where: { id: created.id } }).catch(() => undefined);
      await Promise.allSettled([
        getUploadStorage().deleteQuarantine(modelResult.quarantineKey),
        getUploadStorage().deleteQuarantine(posterResult.quarantineKey),
      ]);
      throw new ApiError('INTERNAL_ERROR', 'Yükleme tamamlanamadı.');
    }

    return NextResponse.json(
      {
        id: created.id,
        status: 'quarantined',
        malwareScanStatus: scanStatus,
        moderationStatus: 'PENDING',
        published: false,
      },
      { status: 201 },
    );
  },
);
