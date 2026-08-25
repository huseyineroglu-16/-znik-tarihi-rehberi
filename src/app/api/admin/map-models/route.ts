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
  parseFormFloat,
  parseFormHttpUrl,
  parseFormInt,
  parseTranslationsField,
  quarantineRef,
  rejectUnknownFormFields,
  requireFormFile,
} from '@/lib/upload/http';

/**
 * POST /api/admin/map-models (spec §7.6, §10, §5.4 "3D Model Yönetimi").
 *
 * Şehir genelinde bağımsız MapModel3D yükleme: GLB/GLTF model + poster
 * (görsel) ZORUNLU; siteId isteğe bağlı (model bir esere bağlanabilir).
 *
 * Güvenlik zinciri — sites/[id]/models referans implementasyonuyla AYNI:
 *  1. withApiHandler: metot kısıtı + multipart payload sınırı + pre-auth
 *     IP rate limit (adminUpload kuralı) + CORS + güvenli hata zarfı
 *  2. requireRole(CONTENT_ADMIN|SUPER_ADMIN) + CSRF (mutation) — iki fazlı:
 *     Faz 1 DB'den ÖNCE (oturumsuz → tek tip 401; F-4), Faz 2 cityAccess
 *     (modelin şehri) — kanonik auth-rbac primitifi
 *  3. Post-auth kullanıcı+IP rate limit (§8.5)
 *  4. Kanonik upload pipeline: validate → sanitize → checksum → quarantine
 *     → malware scan (§10.3/§10.4) — her dosya için
 *  5. Konum (lat/lng WGS84 aralık) + minZoom ≤ maxZoom doğrulaması (§7.6)
 *  6. Kayıt PENDING/quarantine durumlu oluşur; published=false → public
 *     API'de ASLA görünmez (publishedMapModelsWhere filtresi)
 *  7. CREATE audit — yazılamazsa kayıt + karantina dosyaları SİLİNİR
 *     (fail-closed mutasyon sözleşmesi)
 */

const ALLOWED_FORM_FIELDS = [
  'model',
  'poster',
  'lowModel',
  'cityId',
  'siteId',
  'name',
  'description',
  'category',
  'lat',
  'lng',
  'rotationX',
  'rotationY',
  'rotationZ',
  'scale',
  'altitudeOffset',
  'minZoom',
  'maxZoom',
  'sourceName',
  'sourceUrl',
  'licenseType',
] as const;

export const POST = withApiHandler(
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
  async ({ request, form, requestContext }) => {
    if (!form) {
      throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    }
    rejectUnknownFormFields(form, ALLOWED_FORM_FIELDS);

    // ---- Alan doğrulama (auth sonrası; DB'ye henüz dokunulmuyor) ----
    const cityId = validateDbId(form.get('cityId'), 'cityId');
    const name = parseTranslationsField(form, 'name', { required: true });
    const description = parseTranslationsField(form, 'description', { required: false });
    const category = parseBoundedFormString(form, 'category', { max: 100 });
    if (category === null) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: 'category', reason: 'zorunlu alan' }] },
      });
    }

    // Konum: WGS84 aralık doğrulaması (§7.6 "location validate edilir")
    const lat = parseFormFloat(form, 'lat', { min: -90, max: 90 });
    const lng = parseFormFloat(form, 'lng', { min: -180, max: 180 });

    // Dönüşüm/ölçek alanları — sınırılı aralık (§7.6)
    const rotationX = parseFormFloat(form, 'rotationX', { min: -360, max: 360, default: 0 });
    const rotationY = parseFormFloat(form, 'rotationY', { min: -360, max: 360, default: 0 });
    const rotationZ = parseFormFloat(form, 'rotationZ', { min: -360, max: 360, default: 0 });
    const scale = parseFormFloat(form, 'scale', { min: 0.0001, max: 10_000, default: 1 });
    const altitudeOffset = parseFormFloat(form, 'altitudeOffset', {
      min: -10_000,
      max: 10_000,
      default: 0,
    });

    // Zoom aralığı (§7.6 "minZoom/maxZoom makul aralıkta olmalıdır")
    const minZoom = parseFormInt(form, 'minZoom', { min: 0, max: 22, default: 12 });
    const maxZoom = parseFormInt(form, 'maxZoom', { min: 0, max: 22, default: 20 });
    if (minZoom > maxZoom) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: 'minZoom', reason: 'minZoom maxZoom’dan büyük olamaz' }] },
      });
    }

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

    // ---- Şehir + isteğe bağlı site yükleme ----
    const city = await prisma.city.findUnique({
      where: { id: cityId },
      select: { id: true },
    });
    if (!city) {
      throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    }

    let siteId: string | null = null;
    const rawSiteId = form.get('siteId');
    if (rawSiteId !== null && typeof rawSiteId === 'string' && rawSiteId.length > 0) {
      siteId = validateDbId(rawSiteId, 'siteId');
      const site = await prisma.site.findUnique({
        where: { id: siteId },
        select: { id: true, cityId: true, deletedAt: true },
      });
      if (!site || site.deletedAt !== null || site.cityId !== city.id) {
        throw new ApiError('NOT_FOUND', 'Eser bulunamadı.');
      }
    }

    // ---- Faz 2: cityAccess (kanonik requireRole) + post-auth rate limit ----
    const cityAuth = await requireRole(request, ['CONTENT_ADMIN', 'SUPER_ADMIN'], {
      mutation: true,
      cityId: city.id,
    });
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }
    const rateLimitResponse = await enforceAdminUploadRateLimit(
      request,
      cityAuth.session.adminUserId,
    );
    if (rateLimitResponse) return rateLimitResponse;

    // ---- Kanonik upload pipeline (her dosya) ----
    const modelResult = await processUpload({
      kind: 'model',
      data: new Uint8Array(await modelFile.arrayBuffer()),
      originalFilename: modelFile.name,
      actorId: cityAuth.session.adminUserId,
      cityId: city.id,
      requestContext,
    });
    if (!modelResult.ok) throw modelResult.error;

    const posterResult = await processUpload({
      kind: 'poster',
      data: new Uint8Array(await posterFile.arrayBuffer()),
      originalFilename: posterFile.name,
      actorId: cityAuth.session.adminUserId,
      cityId: city.id,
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
        actorId: cityAuth.session.adminUserId,
        cityId: city.id,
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
    const created = await prisma.mapModel3D.create({
      data: {
        cityId: city.id,
        siteId: siteId ?? null,
        name: name as object,
        description: (description ?? undefined) as object | undefined,
        category,
        lat,
        lng,
        rotationX,
        rotationY,
        rotationZ,
        scale,
        altitudeOffset,
        minZoom,
        maxZoom,
        glbUrl: quarantineRef(modelResult.quarantineKey),
        ...(lowModelResult?.ok
          ? { lowGlbUrl: quarantineRef(lowModelResult.quarantineKey) }
          : {}),
        posterUrl: quarantineRef(posterResult.quarantineKey),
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
        createdBy: cityAuth.session.adminUserId,
      },
      select: { id: true },
    });

    // ---- CREATE audit (fail-closed) ----
    const audit = await writeAuditLog({
      actorId: cityAuth.session.adminUserId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'map_model',
      entityId: created.id,
      cityId: city.id,
      afterData: {
        siteId: siteId ?? null,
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
      await prisma.mapModel3D.delete({ where: { id: created.id } }).catch(() => undefined);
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
