import { NextResponse } from 'next/server';
import { requireRole, requireRoleErrorResponse } from '@/lib/auth/requireRole';
import {
  validateEnumValue,
  validatePagination,
  validateDbId,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { cityScopeWhere, resolveCityScope } from '../../__shared__/city-scope';
import { MEDIA_READ_ROLES } from '../../__shared__/roles';
import {
  listMediaRecords,
  MEDIA_MALWARE_SCAN_STATUSES,
  MEDIA_MODERATION_STATUSES,
  parseMediaTypeParam,
  type MediaListWhere,
} from './[id]/media-access';

/**
 * GET /api/admin/media/{type} (spec §8.4, §5.4 "3D Model Yönetimi", §10.4
 * moderasyon/yayın durumu yüzeyi).
 *
 * Medya durum LİSTESİ — type whitelist: site_model | map_model | audio
 * (src/lib/upload/media.ts TEK kaynak; media-access katmanı üzerinden).
 *
 * Güvenlik zinciri:
 *  1. withApiHandler: metot kısıtı + adminRead rate limit (okuma için
 *     uygun kural — publicRead DEĞİL; pre-auth IP katmanı) + CORS +
 *     güvenli hata zarfı
 *  2. requireRole(MEDIA_READ_ROLES: SUPER_ADMIN|CONTENT_ADMIN|VIEWER) —
 *     okuma → CSRF YOK (state değişmez, §6.4)
 *  3. cityAccess: resolveCityScope + cityScopeWhere — yalnız yetkili
 *     şehirlerin kayıtları; SUPER_ADMIN hepsi (§5.2)
 *  4. Filtreler whitelist: moderationStatus/malwareScanStatus kanonik
 *     enum değerleri dışı → 400 (§8.5); bilinmeyen query alanları yok
 *     sayılır (places/sites GET ile aynı sözleşme)
 *  5. Sayfalama: page/pageSize, pageSize ≤ 100 (§8.1)
 *
 * Yanıt: { media: [...], page, pageSize, totalPages } — admin-ui
 * extractList zarf anahtarı `media`. Satır yalnız gerekli alanları taşır
 * (URL/checksum dışı metadata dönmez — veri minimizasyonu).
 */

export const GET = withApiHandler<{ type: string }>(
  { rateLimit: 'adminRead', methods: ['GET'] },
  async ({ request, params, searchParams }) => {
    // ---- Parametre doğrulama (tip whitelist — tek kaynak media.ts) ----
    const mediaType = parseMediaTypeParam(params.type);

    // ---- Yetkilendirme (kanonik; okuma → CSRF yok) ----
    const auth = await requireRole(request, MEDIA_READ_ROLES);
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- Query doğrulama ----
    const { page, pageSize } = validatePagination(searchParams);

    const explicitCityId = searchParams.has('cityId')
      ? validateDbId(searchParams.get('cityId'), 'cityId')
      : undefined;
    const moderationStatus = searchParams.has('moderationStatus')
      ? validateEnumValue(
          searchParams.get('moderationStatus'),
          'moderationStatus',
          MEDIA_MODERATION_STATUSES,
        )
      : undefined;
    const malwareScanStatus = searchParams.has('malwareScanStatus')
      ? validateEnumValue(
          searchParams.get('malwareScanStatus'),
          'malwareScanStatus',
          MEDIA_MALWARE_SCAN_STATUSES,
        )
      : undefined;

    // ---- CityAccess kapsamı (§5.2) ----
    const scope = await resolveCityScope(
      auth.session.adminUserId,
      auth.session.user.role,
    );
    const scoped = cityScopeWhere(scope, explicitCityId);
    if (scoped.forbidden) {
      // Explicit cityId erişim dışı → varlık sızdırmadan reddet.
      const error = requireRoleErrorResponse({
        ok: false,
        status: 403,
        code: 'FORBIDDEN_CITY',
      });
      return NextResponse.json(error.body, { status: error.status });
    }

    const where: MediaListWhere = {
      ...scoped.where,
      ...(moderationStatus !== undefined ? { moderationStatus } : {}),
      ...(malwareScanStatus !== undefined ? { malwareScanStatus } : {}),
    };

    // ---- Liste (media-access katmanı — tip bazlı Prisma) ----
    const { media, total } = await listMediaRecords(mediaType, where, page, pageSize);

    return NextResponse.json({
      media,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  },
);
