import { NextResponse } from 'next/server';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { validateDbId } from '@/lib/api-security/validate';
import { ApiError } from '@/lib/api-security/safeError';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { assertPublishable } from '@/lib/upload/publish-gate';
import { contentTypeForStorageKey } from '@/lib/upload/media';
import {
  isAllowedPublishSourceUrl,
  parseQuarantineRef,
} from '@/lib/upload/http';
import {
  compensatePublicPromotions,
  getUploadStorage,
} from '@/lib/upload/storage';
import { isAllowedCdnUrl } from '@/lib/seo/cdn-assets';
import { assertTestCubeAccess } from '@/lib/dev/test-cube-access';
import {
  fetchMediaRecord,
  PUBLISH_ON,
  updateMediaModerationState,
  updateMediaPublishState,
  type MediaUrlField,
} from '@/app/api/admin/media/[type]/[id]/media-access';

/**
 * POST /api/test-cube/publish — DEV-ONLY test küpü yayınlama.
 *
 * ⚠ ÜRETİMDE/STAGING'DE YOKTUR (404). Explicit test flag'i, local loopback
 * veya server-only test secret olmadan yalnızca güvenli 404 döner.
 *
 * Admin publish akışıyla AYNI kanonik primitifler kullanılır; TEK bilinçli
 * fark: insan moderasyon adımı (approve) test ikamesi olarak bu endpoint
 * içinde yapılır (updateMediaModerationState → APPROVED). Publish-gate
 * YİNE DE ZORUNLUDUR: malwareScanStatus CLEAN değilse yayın YOKTUR
 * (assertPublishable — §10.4). Karantina → public promote, DB güncellemesi
 * ve fail-closed audit davranışı admin publish route'uyla birebirdir.
 */

const TEST_CUBE_ACTOR = 'test-cube-dev';

export const POST = withApiHandler(
  {
    rateLimit: 'adminMutation',
    methods: ['POST'],
    preBodyGuard: assertTestCubeAccess,
  },
  async ({ body, requestContext }) => {
    const id = validateDbId(body?.id, 'id');

    const record = await fetchMediaRecord('map_model', id);
    if (!record) {
      throw new ApiError('NOT_FOUND', 'Kayıt bulunamadı.');
    }

    // DEV endpoint'i yalnızca kendi ürettiği test küpünü yayınlayabilir.
    // ID bilmek başka bir map_model kaydını moderasyon/publish akışına
    // sokmamalıdır; ayrım güvenli 404 ile gizlenir.
    if (record.createdBy !== TEST_CUBE_ACTOR || record.category !== 'test') {
      throw new ApiError('NOT_FOUND', 'Kayıt bulunamadı.');
    }

    // ---- Idempotans: zaten yayında → mutasyon YOK ----
    if (record.published) {
      return NextResponse.json({ id: record.id, published: PUBLISH_ON, alreadyPublished: true });
    }

    // ---- Moderasyon test ikamesi (DEV-ONLY): insan approve adımının
    // yerine geçer. Kanonik moderation güncelleyicisi kullanılır. ----
    await updateMediaModerationState('map_model', record.id, {
      moderationStatus: 'APPROVED',
      updatedBy: TEST_CUBE_ACTOR,
    });

    // ---- Publish gate (TEK kanonik kapı — ZORUNLU; §10.4) ----
    const gate = assertPublishable({
      malwareScanStatus: record.malwareScanStatus,
      moderationStatus: 'APPROVED',
    });
    if (!gate.ok) {
      throw new ApiError('PUBLISH_BLOCKED', gate.message);
    }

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
    for (const [field, url] of Object.entries(record.urls) as Array<[MediaUrlField, string]>) {
      const quarantineKey = parseQuarantineRef(url);
      if (quarantineKey === null) continue;
      const contentType = contentTypeForStorageKey(quarantineKey);
      if (!contentType) {
        console.error('[test-cube publish] unknown storage key content-type', { field });
        throw new ApiError('INTERNAL_ERROR', 'Yayınlanamadı: bilinmeyen dosya türü.');
      }
      try {
        // Track before await so a provider that copies and then times out is
        // still compensated by the idempotent public delete operation.
        promotedPublicKeys.push(quarantineKey);
        const promoted = await storage.promoteToPublic(quarantineKey, { contentType });
        if (promoted.key !== quarantineKey) promotedPublicKeys.push(promoted.key);
        if (!isAllowedCdnUrl(promoted.url)) {
          console.error('[test-cube publish] storage returned URL outside CDN allowlist', { field });
          throw new ApiError('INTERNAL_ERROR', 'Yayınlanamadı: güvenli medya URL üretilemedi.');
        }
        newUrls[field] = promoted.url;
      } catch (error) {
        console.error('[test-cube publish] promoteToPublic failed', {
          field,
          error: error instanceof Error ? error.message : String(error),
        });
        await compensatePublicPromotions(storage, promotedPublicKeys);
        throw new ApiError('INTERNAL_ERROR', 'Yayınlanamadı.');
      }
    }

    // ---- DB güncellemesi (published + public URL'ler) ----
    const publishedAt = new Date();
    try {
      await updateMediaPublishState('map_model', record.id, {
        published: PUBLISH_ON,
        publishedAt,
        urls: newUrls,
        updatedBy: TEST_CUBE_ACTOR,
      });
    } catch (error) {
      await compensatePublicPromotions(storage, promotedPublicKeys);
      throw error;
    }

    // ---- PUBLISH audit (fail-closed) ----
    const audit = await writeAuditLog({
      actorId: TEST_CUBE_ACTOR,
      action: AUDIT_ACTIONS.PUBLISH,
      entityType: record.entityType,
      entityId: record.id,
      cityId: record.cityId,
      beforeData: { published: false },
      afterData: {
        source: 'test-cube',
        published: PUBLISH_ON,
        promotedFields: Object.keys(newUrls),
      },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      await updateMediaPublishState('map_model', record.id, {
        published: false,
        publishedAt: record.publishedAt,
        urls: record.urls,
        updatedBy: TEST_CUBE_ACTOR,
      }).catch(() => undefined);
      await compensatePublicPromotions(storage, promotedPublicKeys);
      throw new ApiError('INTERNAL_ERROR', 'Yayınlanamadı.');
    }

    return NextResponse.json({
      id: record.id,
      published: PUBLISH_ON,
      publishedAt: publishedAt.toISOString(),
    });
  },
);
