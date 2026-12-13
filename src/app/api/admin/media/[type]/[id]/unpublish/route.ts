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
import { contentTypeForStorageKey, extractKeyFromPublicUrl } from '@/lib/upload/media';
import { parseQuarantineRef, quarantineRef } from '@/lib/upload/http';
import { getUploadStorage } from '@/lib/upload/storage';
import {
  fetchMediaRecord,
  parseMediaTypeParam,
  PUBLISH_OFF,
  PUBLISH_ON,
  updateMediaPublishState,
  type MediaUrlField,
} from '../media-access';

/**
 * POST /api/admin/media/{type}/{id}/unpublish (spec §5.4 "içeriği geri
 * çekme", §7.5/§7.6/§7.7).
 *
 * Unpublish HER ZAMAN mümkündür (içeriği geri çekme hakkı): publish-gate
 * burada UYGULANMAZ — scan/onay durumu ne olursa olsun yayın kapatılabilir.
 *
 * Güvenlik zinciri:
 *  1. withApiHandler: metot kısıtı + adminMutation rate limit + CORS +
 *     güvenli hata zarfı
 *  2. requireRole(CONTENT_ADMIN|SUPER_ADMIN) + CSRF (mutation) + cityAccess
 *  3. Public anahtarlar storage/CDN revoke hook'undan geçirilir ve URL alanları
 *     quarantine referanslarına GERİ DÖNER
 *  4. UNPUBLISH audit — yazılamazsa DB + public nesneler geri alınır
 *     (başarısız restore'da published durumuna dönülmez; fail-closed)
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

    // ---- URL alanlarını quarantine referanslarına geri çevir ----
    const revertedUrls: Partial<Record<MediaUrlField, string>> = {};
    const publicObjects: Array<{ key: string; contentType: string }> = [];
    for (const [field, url] of Object.entries(record.urls) as Array<[MediaUrlField, string]>) {
      if (parseQuarantineRef(url) !== null) continue; // zaten karantina referansı
      const key = extractKeyFromPublicUrl(url);
      if (key !== null) {
        const contentType = contentTypeForStorageKey(key);
        if (!contentType) {
          throw new ApiError('INTERNAL_ERROR', 'Yayından kaldırılamadı.');
        }
        publicObjects.push({ key, contentType });
        revertedUrls[field] = quarantineRef(key);
      } else {
        revertedUrls[field] = url;
      }
    }

    // Normal idempotent calls have only quarantine refs. Still reconcile a
    // stale public URL on an already-unpublished record; this closes the
    // partial-failure window where DB state and storage state diverged.
    if (!record.published && publicObjects.length === 0) {
      return NextResponse.json({
        id: record.id,
        published: PUBLISH_OFF,
        alreadyUnpublished: PUBLISH_ON,
      });
    }

    const storage = getUploadStorage();
    const restorePublicObjects = async (
      objects: readonly { key: string; contentType: string }[],
    ): Promise<boolean> => {
      const results = await Promise.allSettled(
        objects.map(({ key, contentType }) =>
          storage.promoteToPublic(key, { contentType }),
        ),
      );
      return results.every((result) => result.status === 'fulfilled');
    };

    // Revoke before changing DB state. If the CDN hook fails, public access is
    // not acknowledged as removed and the DB remains published for retry.
    const revokedObjects: Array<{ key: string; contentType: string }> = [];
    try {
      for (const object of publicObjects) {
        await storage.deletePublic(object.key);
        revokedObjects.push(object);
      }
    } catch (error) {
      console.error('[unpublish] public revoke failed', {
        error: error instanceof Error ? error.message : String(error),
      });
      await restorePublicObjects(revokedObjects);
      throw new ApiError('INTERNAL_ERROR', 'Yayından kaldırılamadı.');
    }

    // ---- DB güncellemesi (published=false) ----
    try {
      await updateMediaPublishState(mediaType, record.id, {
        published: false,
        publishedAt: null,
        ...(Object.keys(revertedUrls).length > 0 ? { urls: revertedUrls } : {}),
        updatedBy: auth.session.adminUserId,
      });
    } catch {
      // DB update failed after revoke: restore the public objects so a retry
      // does not leave a published record pointing at missing files.
      await restorePublicObjects(publicObjects);
      throw new ApiError('INTERNAL_ERROR', 'Yayından kaldırılamadı.');
    }

    // ---- UNPUBLISH audit (fail-closed) ----
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: AUDIT_ACTIONS.UNPUBLISH,
      entityType: record.entityType,
      entityId: record.id,
      cityId: record.cityId,
       beforeData: { published: record.published },
      afterData: { published: false, revertedFields: Object.keys(revertedUrls) },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      // Fail-closed: audit'siz mutasyon yok. Restore the DB snapshot even if
      // a provider cannot immediately restore an object: the object was
      // already revoked, so this cannot re-open public access, and the next
      // unpublish retry can reconcile the missing CDN object.
      await updateMediaPublishState(mediaType, record.id, {
        published: record.published ? PUBLISH_ON : PUBLISH_OFF,
        publishedAt: record.publishedAt,
        urls: record.urls, // eski (public) URL değerlerine dönüş
        updatedBy: auth.session.adminUserId,
      }).catch(() => undefined);
      await restorePublicObjects(publicObjects);
      throw new ApiError('INTERNAL_ERROR', 'Yayından kaldırılamadı.');
    }

    return NextResponse.json({ id: record.id, published: false });
  },
);
