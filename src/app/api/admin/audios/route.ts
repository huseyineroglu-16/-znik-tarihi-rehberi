import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { requireRole, requireRoleErrorResponse } from '@/lib/auth/requireRole';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { validateDbId } from '@/lib/api-security/validate';
import { ApiError } from '@/lib/api-security/safeError';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { isLanguageCode } from '@/lib/i18n/languages';
import { getMultipartMaxBodyBytes, getMaxAudioDurationSec } from '@/lib/upload/config';
import { processUpload } from '@/lib/upload/pipeline';
import { getUploadStorage } from '@/lib/upload/storage';
import {
  enforceAdminUploadRateLimit,
  getFormString,
  parseBoundedFormString,
  parseFormBoolean,
  parseFormHttpUrl,
  parseTranslationsField,
  quarantineRef,
  rejectUnknownFormFields,
  requireFormFile,
  sanitizeTranscriptTranslations,
} from '@/lib/upload/http';

/**
 * POST /api/admin/audios (spec §7.7, §10, §5.4 "Ses Kayıtları").
 *
 * Audio yükleme — güvenlik zinciri sites/[id]/models ile AYNI (bkz. o
 * route'un başlık açıklaması; requireRole iki fazlı — Faz 1 DB'den önce,
 * oturumsuz istek cityId geçerliliğinden bağımsız 401; F-4) + tür bazlı
 * ek kurallar:
 *
 *  - lang: KANONİK dil whitelist'i (tr/en — src/lib/i18n/languages.ts,
 *    i18n-content-security sahipliği; spec §7.7 "lang ISO whitelist")
 *  - type: §7.7 whitelist — audio_guide|story|child|intro|short_info
 *  - title/transcript: KANONİK translation doğrulaması (isValidTranslations)
 *    + transcript alan-özel sanitizasyonu (§7.7 "transcript sanitize edilir",
 *    §10.6 XSS): kontrol karakterleri düşer, düz metin saklanır
 *  - durationSec: SUNUCU tarafında ölçülür (parse-audio; istemci beyanı
 *    KULLANILMAZ) ve §10.3 üst sınırıyla validate.ts'te zorlanır
 *  - cityId ZORUNLU: cityAccess (§5.2/§6.3) şehir olmadan işletilemez —
 *    şehirsiz ses kaydı bu endpoint'ten OLUŞMAZ (fail-closed)
 */

/** §7.7 type whitelist'i → Prisma AudioType enum değerleri. */
const AUDIO_TYPE_MAP = {
  audio_guide: 'AUDIO_GUIDE',
  story: 'STORY',
  child: 'CHILD',
  intro: 'INTRO',
  short_info: 'SHORT_INFO',
} as const;

const ALLOWED_FORM_FIELDS = [
  'audio',
  'cityId',
  'siteId',
  'lang',
  'type',
  'title',
  'transcript',
  'isPrimary',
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

    // ---- Alan doğrulama ----
    const cityId = validateDbId(form.get('cityId'), 'cityId');

    // lang: kanonik whitelist (i18n-content-security)
    const lang = getFormString(form, 'lang');
    if (!lang || !isLanguageCode(lang)) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: 'lang', reason: 'izin verilmeyen dil kodu' }] },
      });
    }

    // type: §7.7 whitelist
    const typeRaw = getFormString(form, 'type');
    const audioType =
      typeRaw !== null && typeRaw in AUDIO_TYPE_MAP
        ? AUDIO_TYPE_MAP[typeRaw as keyof typeof AUDIO_TYPE_MAP]
        : null;
    if (!audioType) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: 'type', reason: 'izin verilmeyen ses türü' }] },
      });
    }

    const title = parseTranslationsField(form, 'title', { required: true });
    const transcriptRaw = parseTranslationsField(form, 'transcript', { required: false });
    // §7.7/§10.6: transcript sanitize — kontrol karakterleri düşer, uzunluk
    // sınırlanır; değerler düz metin olarak saklanır (render escape eder).
    const transcript =
      transcriptRaw !== null ? sanitizeTranscriptTranslations(transcriptRaw) : null;

    const isPrimary = parseFormBoolean(form, 'isPrimary', false);
    const sourceName = parseBoundedFormString(form, 'sourceName', { max: 200 });
    const sourceUrl = parseFormHttpUrl(form, 'sourceUrl');
    const licenseType = parseBoundedFormString(form, 'licenseType', { max: 100 });

    const audioFile = requireFormFile(form, 'audio');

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

    // ---- Kanonik upload pipeline (süre/limit doğrulaması içeride) ----
    const audioResult = await processUpload({
      kind: 'audio',
      data: new Uint8Array(await audioFile.arrayBuffer()),
      originalFilename: audioFile.name,
      actorId: cityAuth.session.adminUserId,
      cityId: city.id,
      requestContext,
    });
    if (!audioResult.ok) throw audioResult.error;

    // durationSec SUNUCU tarafından ölçülmüştür (validate.ts: parse-audio +
    // getMaxAudioDurationSec sınırı); istemci değeri kabul EDİLMEZ.
    const durationSec = audioResult.metadata.durationSec;
    if (durationSec === undefined || durationSec <= 0 || durationSec > getMaxAudioDurationSec()) {
      // Savunma derinliği: pipeline sözleşme ihlalinde kayıt OLUŞMAZ.
      await getUploadStorage().deleteQuarantine(audioResult.quarantineKey).catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Yükleme tamamlanamadı.');
    }

    // ---- Kayıt (PENDING + karantina referansı; public URL YOK) ----
    const created = await prisma.audio.create({
      data: {
        cityId: city.id,
        siteId: siteId ?? null,
        lang,
        type: audioType,
        title: title as object,
        url: quarantineRef(audioResult.quarantineKey),
        durationSec,
        transcript: (transcript ?? undefined) as object | undefined,
        sourceName,
        sourceUrl,
        licenseType,
        isPrimary,
        published: false,
        moderationStatus: 'PENDING',
        malwareScanStatus: audioResult.scanStatus,
        malwareScanAt: audioResult.scannedAt,
        fileChecksum: audioResult.checksum,
         createdBy: cityAuth.session.adminUserId,
      },
      select: { id: true },
    });

    // ---- CREATE audit (fail-closed) ----
    const audit = await writeAuditLog({
      actorId: cityAuth.session.adminUserId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'audio',
      entityId: created.id,
      cityId: city.id,
      afterData: {
        siteId: siteId ?? null,
        lang,
        type: audioType,
        audioKey: audioResult.quarantineKey,
        durationSec,
        checksum: audioResult.checksum,
        malwareScanStatus: audioResult.scanStatus,
      },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      // Fail-closed: audit'siz mutasyon yok — kayıt + karantina dosyası silinir.
      await prisma.audio.delete({ where: { id: created.id } }).catch(() => undefined);
      await getUploadStorage().deleteQuarantine(audioResult.quarantineKey).catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Yükleme tamamlanamadı.');
    }

    return NextResponse.json(
      {
        id: created.id,
        status: 'quarantined',
        malwareScanStatus: audioResult.scanStatus,
        moderationStatus: 'PENDING',
        published: false,
        durationSec,
      },
      { status: 201 },
    );
  },
);
