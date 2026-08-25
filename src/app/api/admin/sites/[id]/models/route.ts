import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { requireRole, requireRoleErrorResponse } from '@/lib/auth/requireRole';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { validateDbId } from '@/lib/api-security/validate';
import { ApiError } from '@/lib/api-security/safeError';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { getMultipartMaxBodyBytes } from '@/lib/upload/config';
import { processUpload } from '@/lib/upload/pipeline';
import { getUploadStorage } from '@/lib/upload/storage';
import {
  combineScanStatuses,
  enforceAdminUploadRateLimit,
  parseBoundedFormString,
  parseFormHttpUrl,
  parseTranslationsField,
  quarantineRef,
  rejectUnknownFormFields,
  requireFormFile,
} from '@/lib/upload/http';

/**
 * POST /api/admin/sites/{id}/models (spec §8.4, §10, §5.4 "3D Model
 * Yönetimi", §7.5).
 *
 * SiteModel yükleme: GLB/GLTF model + poster (görsel) ZORUNLU.
 *
 * Güvenlik zinciri:
 *  1. withApiHandler: metot kısıtı + multipart payload sınırı + pre-auth
 *     IP rate limit (adminUpload kuralı) + CORS + güvenli hata zarfı
 *  2. requireRole(CONTENT_ADMIN|SUPER_ADMIN) + CSRF (mutation) + cityAccess
 *     (site'nin şehri) — kanonik auth-rbac primitifi
 *  3. Post-auth kullanıcı+IP rate limit (§8.5)
 *  4. Kanonik upload pipeline: validate → sanitize → checksum → quarantine
 *     → malware scan (§10.3/§10.4) — her dosya için
 *  5. Kayıt PENDING/quarantine durumlu oluşur; published=false → public
 *     API'de ASLA görünmez (publishedScope filtresi)
 *  6. CREATE audit — yazılamazsa kayıt + karantina dosyaları SİLİNİR
 *     (fail-closed mutasyon sözleşmesi)
 */

const ALLOWED_FORM_FIELDS = [
  'model',
  'poster',
  'lowModel',
  'name',
  'description',
  'period',
  'sourceName',
  'sourceUrl',
  'licenseType',
] as const;

export const POST = withApiHandler<{ id: string }>(
  {
    rateLimit: 'adminUpload',
    methods: ['POST'],
    bodyMode: 'multipart',
    maxBodyBytes: getMultipartMaxBodyBytes(),
    preBodyGuard: async (request) => {
      const auth = await requireRole(request, ['CONTENT_ADMIN', 'SUPER_ADMIN'], {
        mutation: true,
      });
      if (!auth.ok) {
        const error = requireRoleErrorResponse(auth);
        return NextResponse.json(error.body, { status: error.status });
      }
    },
  },
  async ({ request, params, form, requestContext }) => {
    // ---- Parametre doğrulama ----
    const siteId = validateDbId(params.id, 'id');

    // ---- Site yükleme (soft-delete hariç) ----
    const site = await prisma.site.findUnique({
      where: { id: siteId },
      select: { id: true, cityId: true, deletedAt: true },
    });
    if (!site || site.deletedAt !== null) {
      throw new ApiError('NOT_FOUND', 'Eser bulunamadı.');
    }

    // ---- Yetkilendirme (kanonik) + post-auth rate limit ----
    const auth = await requireRole(request, ['CONTENT_ADMIN', 'SUPER_ADMIN'], {
      mutation: true,
      cityId: site.cityId,
    });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }
    const rateLimitResponse = await enforceAdminUploadRateLimit(request, auth.session.adminUserId);
    if (rateLimitResponse) return rateLimitResponse;

    if (!form) {
      throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    }
    rejectUnknownFormFields(form, ALLOWED_FORM_FIELDS);

    // ---- Alan doğrulama ----
    const name = parseTranslationsField(form, 'name', { required: true });
    const description = parseTranslationsField(form, 'description', { required: false });
    const period = parseBoundedFormString(form, 'period', { max: 64 });
    const sourceName = parseBoundedFormString(form, 'sourceName', { max: 200 });
    const sourceUrl = parseFormHttpUrl(form, 'sourceUrl');
    const licenseType = parseBoundedFormString(form, 'licenseType', { max: 100 });

    const modelFile = requireFormFile(form, 'model');
    const posterFile = requireFormFile(form, 'poster');
    const lowModelFile = form.get('lowModel');
    if (lowModelFile !== null && !(lowModelFile instanceof File)) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: 'lowModel', reason: 'dosya bekleniyor' }] },
      });
    }

    // ---- Kanonik upload pipeline (her dosya) ----
    const modelResult = await processUpload({
      kind: 'model',
      data: new Uint8Array(await modelFile.arrayBuffer()),
      originalFilename: modelFile.name,
      actorId: auth.session.adminUserId,
      cityId: site.cityId,
      requestContext,
    });
    if (!modelResult.ok) throw modelResult.error;

    const posterResult = await processUpload({
      kind: 'poster',
      data: new Uint8Array(await posterFile.arrayBuffer()),
      originalFilename: posterFile.name,
      actorId: auth.session.adminUserId,
      cityId: site.cityId,
      requestContext,
    });
    if (!posterResult.ok) {
      // Poster reddi → model karantina dosyasını geri al (rollback)
      await getUploadStorage().deleteQuarantine(modelResult.quarantineKey).catch(() => undefined);
      throw posterResult.error;
    }

    let lowModelResult: Awaited<ReturnType<typeof processUpload>> | null = null;
    if (lowModelFile instanceof File) {
      lowModelResult = await processUpload({
        kind: 'model',
        data: new Uint8Array(await lowModelFile.arrayBuffer()),
        originalFilename: lowModelFile.name,
        actorId: auth.session.adminUserId,
        cityId: site.cityId,
        requestContext,
      });
      if (!lowModelResult.ok) {
        await Promise.allSettled([
          getUploadStorage().deleteQuarantine(modelResult.quarantineKey),
          getUploadStorage().deleteQuarantine(posterResult.quarantineKey),
        ]);
        throw lowModelResult.error;
      }
    }

    const scanStatus = combineScanStatuses(
      lowModelResult?.ok
        ? [modelResult.scanStatus, posterResult.scanStatus, lowModelResult.scanStatus]
        : [modelResult.scanStatus, posterResult.scanStatus],
    );

    // ---- Kayıt (PENDING + karantina referansları; public URL YOK) ----
    const created = await prisma.siteModel.create({
      data: {
        siteId: site.id,
        cityId: site.cityId,
        period,
        name: name as object,
        description: (description ?? undefined) as object | undefined,
        glbUrl: quarantineRef(modelResult.quarantineKey),
        ...(lowModelResult?.ok
          ? { lowGlbUrl: quarantineRef(lowModelResult.quarantineKey) }
          : {}),
        posterUrl: quarantineRef(posterResult.quarantineKey),
        fileSizeKB: Math.ceil(modelResult.sizeBytes / 1024),
        polygonCount: modelResult.metadata.triangleCount ?? null,
        sourceName,
        sourceUrl,
        licenseType,
        published: false,
        moderationStatus: 'PENDING',
        malwareScanStatus: scanStatus,
        malwareScanAt: modelResult.scannedAt,
        fileChecksum: modelResult.checksum,
        modelFileChecksum: modelResult.checksum,
        ...(lowModelResult?.ok
          ? { lowModelFileChecksum: lowModelResult.checksum }
          : {}),
        posterFileChecksum: posterResult.checksum,
        createdBy: auth.session.adminUserId,
      },
      select: { id: true },
    });

    // ---- CREATE audit (fail-closed) ----
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'site_model',
      entityId: created.id,
      cityId: site.cityId,
      afterData: {
        siteId: site.id,
        modelKey: modelResult.quarantineKey,
        posterKey: posterResult.quarantineKey,
        checksum: modelResult.checksum,
        lowModelChecksum: lowModelResult?.ok ? lowModelResult.checksum : null,
        posterChecksum: posterResult.checksum,
        malwareScanStatus: scanStatus,
      },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      // Fail-closed: audit'siz mutasyon yok — kayıt + karantina dosyaları silinir.
      await prisma.siteModel.delete({ where: { id: created.id } }).catch(() => undefined);
      await Promise.allSettled([
        getUploadStorage().deleteQuarantine(modelResult.quarantineKey),
        getUploadStorage().deleteQuarantine(posterResult.quarantineKey),
        ...(lowModelResult?.ok
          ? [getUploadStorage().deleteQuarantine(lowModelResult.quarantineKey)]
          : []),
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
