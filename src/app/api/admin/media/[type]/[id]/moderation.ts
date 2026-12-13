import { NextResponse } from 'next/server';
import {
  requireRole,
  requireRoleErrorResponse,
  requireSessionCityAccess,
} from '@/lib/auth/requireRole';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { ApiError } from '@/lib/api-security/safeError';
import { validateDbId } from '@/lib/api-security/validate';
import {
  fetchMediaRecord,
  MODERATION_PENDING,
  parseMediaTypeParam,
  updateMediaModerationState,
} from './media-access';
import { MODERATION_ROLES } from '../../../__shared__/roles';

/**
 * POST /api/admin/media/{type}/{id}/approve ve /reject (spec §10.4, §5.4).
 *
 * Moderasyon akışı: moderationStatus PENDING → APPROVED/REJECTED.
 *
 * Güvenlik:
 *  - MODERATION_ROLES (SUPER_ADMIN/CONTENT_ADMIN — separation of duties,
 *    §5.2) + CSRF + cityAccess (kayıt şehri üzerinden).
 *  - Yalnız PENDING durumundan geçiş yapılır; hedef durumdaki istek
 *    idempotent no-op; diğer geçişler 409 (QUARANTINED/REJECTED kayıtlar
 *    moderasyon kararıyla AÇILAMAZ — yeniden yükleme akışı gerekir).
 *  - approve YAYINLAMAZ: published/malwareScan dokunulmaz; publish ayrı
 *    kapıdır ve APPROVED + CLEAN gerektirir (publish-gate).
 *  - Audit: UPDATE action'ı + before/after moderationStatus (fail-closed —
 *    audit yazılamazsa durum GERİ ALINIR).
 */

export async function handleMediaModeration(
  request: Request,
  params: { type: string; id: string },
  requestContext: { ipAddress: string | null; userAgent: string | null; requestId: string | null },
  decision: 'approve' | 'reject',
): Promise<Response> {
  const targetStatus = decision === 'approve' ? 'APPROVED' as const : 'REJECTED' as const;
  const alreadyKey = decision === 'approve' ? 'alreadyApproved' : 'alreadyRejected';

  // ---- Faz-1 yetkilendirme (DB lookup öncesi) ----
  const auth = await requireRole(request, MODERATION_ROLES, { mutation: true });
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

  // ---- Faz-2 cityAccess kontrolü ----
  const cityAuth = await requireSessionCityAccess(request, auth.session, record.cityId);
  if (!cityAuth.ok) {
    const error = requireRoleErrorResponse(cityAuth);
    return NextResponse.json(error.body, { status: error.status });
  }

  // ---- Idempotans: hedef durumda → mutasyon YOK, audit YOK ----
  if (record.moderationStatus === targetStatus) {
    return NextResponse.json({
      id: record.id,
      moderationStatus: record.moderationStatus,
      [alreadyKey]: true,
    });
  }

  // ---- Geçiş kuralı: yalnız PENDING → APPROVED/REJECTED ----
  if (record.moderationStatus !== MODERATION_PENDING) {
    throw new ApiError(
      'VALIDATION_ERROR',
      'Bu kayıt moderasyon için uygun durumda değil.',
      {
        status: 409,
        details: {
          fields: [
            {
              field: 'moderationStatus',
              reason: `geçiş yalnızca PENDING durumundan yapılabilir (mevcut: ${record.moderationStatus})`,
            },
          ],
        },
      },
    );
  }

  // ---- Durum güncellemesi ----
  await updateMediaModerationState(mediaType, record.id, {
    moderationStatus: targetStatus,
    updatedBy: auth.session.adminUserId,
  });

  // ---- Audit (fail-closed) ----
  const audit = await writeAuditLog({
    actorId: auth.session.adminUserId,
    action: AUDIT_ACTIONS.UPDATE,
    entityType: record.entityType,
    entityId: record.id,
    cityId: record.cityId,
    beforeData: { moderationStatus: record.moderationStatus },
    afterData: { moderationStatus: targetStatus, decision },
    ipAddress: requestContext.ipAddress,
    userAgent: requestContext.userAgent,
    requestId: requestContext.requestId,
    result: 'success',
  });
  if (!audit.ok) {
    // Fail-closed: PENDING'e geri al.
    await updateMediaModerationState(mediaType, record.id, {
      moderationStatus: 'PENDING',
      updatedBy: auth.session.adminUserId,
    }).catch(() => undefined);
    throw new ApiError('INTERNAL_ERROR', 'Moderasyon kararı kaydedilemedi.');
  }

  return NextResponse.json({ id: record.id, moderationStatus: targetStatus });
}
