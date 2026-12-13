import { NextResponse } from 'next/server';
import {
  requireRole,
  requireRoleErrorResponse,
  requireSessionCityAccess,
} from '@/lib/auth/requireRole';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { validateDbId } from '@/lib/api-security/validate';
import { ApiError } from '@/lib/api-security/safeError';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { assertPublishable } from '@/lib/upload/publish-gate';
import { contentTypeForStorageKey } from '@/lib/upload/media';
import { isValidSha256Checksum } from '@/lib/upload/checksum';
import {
  isAllowedPublishSourceUrl,
  parseQuarantineRef,
} from '@/lib/upload/http';
import {
  compensatePublicPromotions,
  getUploadStorage,
} from '@/lib/upload/storage';
import { isAllowedCdnUrl } from '@/lib/seo/cdn-assets';
import {
  fetchMediaRecord,
  parseMediaTypeParam,
  PUBLISH_ON,
  updateMediaPublishState,
  type MediaUrlField,
} from '../media-access';

/**
 * POST /api/admin/media/{type}/{id}/publish (spec §10.4, §7.5/§7.6/§7.7,
 * §5.2 "Editor publish edemez; publish ayrı yetki ister").
 *
 * type whitelist: site_model | map_model | audio (media.ts — TEK kaynak).
 *
 * Güvenlik zinciri:
 *  1. withApiHandler: metot kısıtı + adminMutation rate limit + CORS +
 *     güvenli hata zarfı
 *  2. requireRole(CONTENT_ADMIN|SUPER_ADMIN) + CSRF (mutation) + cityAccess
 *     — Editor/Translator/vb. publish EDEMEZ (§5.2 separation of duties)
 *  3. PUBLISH-GATE ZORUNLU (publish-gate.ts — TEK kanonik kapı):
 *     malwareScanStatus=CLEAN + moderationStatus=APPROVED değilse 409
 *     PUBLISH_BLOCKED; dosya karantinada KALIR (§10.4)
 *  4. Karantina → public promote: public URL yalnız BU noktada üretilir
 *  5. PUBLISH audit/DB/promote failure — DB state rollback + all promoted
 *     public objects compensation (fail-closed)
 */

export const POST = withApiHandler<{ type: string; id: string }>(
  {
    rateLimit: 'adminMutation',
    methods: ['POST'],
  },
  async ({ request, params, requestContext }) => {
    // ---- Faz-1 yetkilendirme (DB lookup öncesi) ----
    const auth = await requireRole(request, ['CONTENT_ADMIN', 'SUPER_ADMIN'], {
      mutation: true,
    });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- Parametre doğrulama ----
    const mediaType = parseMediaTypeParam(params.type);
    const id = validateDbId(params.id, 'id');

    // ---- Kayıt yükleme ----
    const record = await fetchMediaRecord(mediaType, id);
    if (!record || !record.cityId) {
      throw new ApiError('NOT_FOUND', 'Kayıt bulunamadı.');
    }

    const cityAuth = await requireSessionCityAccess(request, auth.session, record.cityId);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- Idempotans: zaten yayında → mutasyon YOK, audit YOK ----
    if (record.published) {
      return NextResponse.json({ id: record.id, published: PUBLISH_ON, alreadyPublished: true });
    }

    // ---- Publish gate (TEK kanonik kapı — ZORUNLU) ----
    const gate = assertPublishable(record);
    if (!gate.ok) {
      // Mutasyon olmadı → audit best-effort (güvenlik olayı olarak kayda değer).
      const blocked = await writeAuditLog({
        actorId: auth.session.adminUserId,
        action: AUDIT_ACTIONS.PUBLISH,
        entityType: record.entityType,
        entityId: record.id,
        cityId: record.cityId,
        beforeData: {
          published: record.published,
          malwareScanStatus: record.malwareScanStatus,
          moderationStatus: record.moderationStatus,
        },
        afterData: { blocked: gate.reason },
        ipAddress: requestContext.ipAddress,
        userAgent: requestContext.userAgent,
        requestId: requestContext.requestId,
        result: 'failure',
      });
      if (!blocked.ok) {
        console.error('[publish] blocked-publish audit could not be persisted');
      }
      throw new ApiError('PUBLISH_BLOCKED', gate.message);
    }

    // Existing non-quarantine references are retained by the publish route.
    // They must already be canonical public URLs; an admin must not be able
    // to publish an arbitrary external model/media URL.
    const unsafeSource = Object.entries(record.urls).find(
      ([, url]) => !isAllowedPublishSourceUrl(url),
    );
    if (unsafeSource) {
      throw new ApiError(
        'PUBLISH_BLOCKED',
        'Yayınlanamadı: medya URL adresi güvenli depolama kaynağında değil.',
      );
    }

    // ---- Karantina → public promote (public URL yalnız burada üretilir) ----
    const storage = getUploadStorage();
    const newUrls: Partial<Record<MediaUrlField, string>> = {};
    const promotedPublicKeys: string[] = [];
    let dbUpdateAttempted = false;
    let dbRollbackAttempted = false;

    try {
      for (const [field, url] of Object.entries(record.urls) as Array<[MediaUrlField, string]>) {
        const quarantineKey = parseQuarantineRef(url);
        if (quarantineKey === null) continue; // public/harici referans → olduğu gibi
        const contentType = contentTypeForStorageKey(quarantineKey);
        if (!contentType) {
          // Bilinmeyen anahtar biçimi — fail-closed, promote EDİLMEZ.
          console.error('[publish] unknown storage key content-type', { field });
          throw new ApiError('INTERNAL_ERROR', 'Yayınlanamadı: bilinmeyen dosya türü.');
        }
        // Every independently uploaded object must retain its own checksum.
        // Do not promote records whose integrity metadata is absent/malformed.
        if (!isValidSha256Checksum(record.checksums[field])) {
          throw new ApiError('INTERNAL_ERROR', 'Yayınlanamadı: dosya bütünlüğü doğrulanamadı.');
        }
        try {
          // Track before awaiting: a provider may copy the object and then
          // throw (timeout/connection loss). deletePublic is idempotent and
          // therefore also covers that ambiguous outcome.
          promotedPublicKeys.push(quarantineKey);
          const promoted = await storage.promoteToPublic(quarantineKey, { contentType });
          if (promoted.key !== quarantineKey) promotedPublicKeys.push(promoted.key);
          if (!isAllowedCdnUrl(promoted.url)) {
            console.error('[publish] storage returned URL outside CDN allowlist', { field });
            throw new ApiError('INTERNAL_ERROR', 'Yayınlanamadı: güvenli medya URL üretilemedi.');
          }
          newUrls[field] = promoted.url;
        } catch (error) {
          // Neden admin'e anlamlı mesajla döner (iç path/stack SIZMAZ); ayrıntı
          // yalnızca sunucu log'unda kalır.
          console.error('[publish] promoteToPublic failed', {
            field,
            error: error instanceof Error ? error.message : String(error),
          });
          if (error instanceof ApiError) throw error;
          const code = (error as NodeJS.ErrnoException | null)?.code;
          if (code === 'ENOENT') {
            throw new ApiError(
              'INTERNAL_ERROR',
              'Yayınlanamadı: karantina dosyası depoda bulunamadı.',
            );
          }
          throw new ApiError('INTERNAL_ERROR', 'Yayınlanamadı.');
        }
      }

      // ---- DB güncellemesi (published=true + public URL'ler) ----
      const publishedAt = new Date();
      dbUpdateAttempted = true;
      await updateMediaPublishState(mediaType, record.id, {
        published: PUBLISH_ON,
        publishedAt,
        urls: newUrls,
        updatedBy: auth.session.adminUserId,
      });

      // ---- PUBLISH audit (fail-closed) ----
      const audit = await writeAuditLog({
        actorId: auth.session.adminUserId,
        action: AUDIT_ACTIONS.PUBLISH,
        entityType: record.entityType,
        entityId: record.id,
        cityId: record.cityId,
        beforeData: { published: false },
        afterData: {
          published: PUBLISH_ON,
          promotedFields: Object.keys(newUrls),
          malwareScanStatus: record.malwareScanStatus,
          moderationStatus: record.moderationStatus,
        },
        ipAddress: requestContext.ipAddress,
        userAgent: requestContext.userAgent,
        requestId: requestContext.requestId,
        result: 'success',
      });
      if (!audit.ok) {
        // Fail-closed: audit'siz mutasyon yok — DB güncellemesi geri alınır.
        dbRollbackAttempted = true;
        await updateMediaPublishState(mediaType, record.id, {
          published: false,
          publishedAt: record.publishedAt,
          urls: record.urls, // eski (karantina) referanslarına dönüş
          updatedBy: auth.session.adminUserId,
        }).catch(() => undefined);
        throw new ApiError('INTERNAL_ERROR', 'Yayınlanamadı.');
      }

      return NextResponse.json({
        id: record.id,
        published: PUBLISH_ON,
        publishedAt: publishedAt.toISOString(),
      });
    } catch (error) {
      // A failed DB call can have an ambiguous outcome. Restore the old state
      // before deleting public objects; if restore also fails, both failures
      // remain fail-closed and are logged without exposing internals.
      if (dbUpdateAttempted && !dbRollbackAttempted) {
        dbRollbackAttempted = true;
        await updateMediaPublishState(mediaType, record.id, {
          published: false,
          publishedAt: record.publishedAt,
          urls: record.urls,
          updatedBy: auth.session.adminUserId,
        }).catch((rollbackError) => {
          console.error('[publish] DB compensation failed', {
            error: rollbackError instanceof Error ? rollbackError.message : String(rollbackError),
          });
        });
      }
      await compensatePublicPromotions(storage, promotedPublicKeys);
      throw error;
    }
  },
);
