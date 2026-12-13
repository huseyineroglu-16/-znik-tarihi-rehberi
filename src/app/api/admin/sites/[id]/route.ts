import { NextResponse } from 'next/server';
import type { RestorationStatus } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import {
  requireRole,
  requireRoleErrorResponse,
  requireSessionCityAccess,
} from '@/lib/auth/requireRole';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { ApiError } from '@/lib/api-security/safeError';
import {
  rejectUnknownFields,
  validateDbId,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { isValidSlugFormat } from '@/lib/seo/slugs';
import {
  optionalBoolean,
  optionalBoundedString,
  optionalHttpUrl,
  optionalHttpUrlArray,
  optionalInt,
  optionalJsonRecord,
  optionalNumber,
  optionalOpeningHours,
  optionalStringArray,
  optionalTranslations,
  PUBLISH_OFF,
  PUBLISH_ON,
  isInsideBoundingBox,
} from '../../__shared__/json-fields';
import {
  PUBLISH_ROLES,
  SITE_DELETE_ROLES,
  SITE_READ_ROLES,
  SITE_TRANSLATOR_FIELDS,
  SITE_WRITE_ROLES,
} from '../../__shared__/roles';

/**
 * GET/PATCH/DELETE /api/admin/sites/{id} (spec §8.4, §5.4, §7.4).
 *
 * GET: SITE_READ_ROLES + cityAccess (SPONSOR_MANAGER/ANALYST 403 — §21.2).
 * PATCH: SITE_WRITE_ROLES + TRANSLATOR (yalnız SITE_TRANSLATOR_FIELDS —
 * §21.2 "Translator sadece translation alanlarını günceller"); published
 * geçişi PUBLISH_ROLES'a özeldir (§5.2 Editor publish EDEMEZ); bbox dışı
 * konum değişikliği override gerekçesi ister (§5.4).
 * DELETE: SITE_DELETE_ROLES (Editor silemez); SOFT DELETE — deletedAt
 * (ADR-0009) + delete audit'i (§5.4).
 */

const PATCH_ALLOWED_FIELDS = [
  'slug',
  'name',
  'alternativeNames',
  'category',
  'periods',
  'shortDescription',
  'longDescription',
  'story',
  'childDescription',
  'lat',
  'lng',
  'address',
  'visitDurationMin',
  'openingHours',
  'accessibility',
  'restorationStatus',
  'priority',
  'featured',
  'published',
  'metaTitle',
  'metaDescription',
  'coverImage',
  'gallery',
  'locationOverrideReason',
] as const;

const RESTORATION_STATUSES = ['NONE', 'IN_PROGRESS', 'PLANNED', 'COMPLETED'] as const;

const SITE_SELECT = {
  id: true,
  cityId: true,
  slug: true,
  name: true,
  alternativeNames: true,
  category: true,
  periods: true,
  shortDescription: true,
  longDescription: true,
  story: true,
  childDescription: true,
  lat: true,
  lng: true,
  address: true,
  visitDurationMin: true,
  openingHours: true,
  accessibility: true,
  restorationStatus: true,
  priority: true,
  featured: true,
  published: PUBLISH_ON,
  publishedAt: true,
  moderationStatus: true,
  metaTitle: true,
  metaDescription: true,
  coverImage: true,
  gallery: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

interface SiteRecord {
  id: string;
  cityId: string;
  slug: string;
  name: object;
  alternativeNames: string[];
  category: string;
  periods: string[];
  shortDescription: object | null;
  longDescription: object | null;
  story: object | null;
  childDescription: object | null;
  lat: number;
  lng: number;
  address: string | null;
  visitDurationMin: number | null;
  openingHours: object | null;
  accessibility: object | null;
  restorationStatus: RestorationStatus;
  priority: number;
  featured: boolean;
  published: boolean;
  publishedAt: Date | null;
  metaTitle: string | null;
  metaDescription: string | null;
  coverImage: string | null;
  gallery: string[];
  deletedAt: Date | null;
}

async function loadSite(id: string): Promise<SiteRecord | null> {
  return (prisma.site.findUnique({
    where: { id },
    select: SITE_SELECT,
  }) as unknown as Promise<SiteRecord | null>);
}

/** §21.2: TRANSLATOR yalnızca çeviri alanlarına dokunabilir. */
async function rejectTranslatorFieldEscalation(
  adminUserId: string,
  role: string,
  body: Record<string, unknown>,
  cityId: string,
  requestContext: { ipAddress: string | null; userAgent: string | null; requestId: string | null },
): Promise<Response | null> {
  if (role !== 'TRANSLATOR') return null;
  const attempted = Object.keys(body).filter((key) => !SITE_TRANSLATOR_FIELDS.has(key));
  if (attempted.length === 0) return null;
  await writeAuditLog({
    actorId: adminUserId,
    action: AUDIT_ACTIONS.FAILED_AUTHORIZATION,
    entityType: 'site',
    afterData: { code: 'FORBIDDEN_ROLE', attemptedFields: attempted },
    cityId,
    ipAddress: requestContext.ipAddress,
    userAgent: requestContext.userAgent,
    requestId: requestContext.requestId,
    result: 'failure',
  });
  return NextResponse.json(
    {
      error: {
        code: 'FORBIDDEN_ROLE',
        message: 'Translator yalnızca çeviri alanlarını güncelleyebilir.',
      },
    },
    { status: 403 },
  );
}

export const GET = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['GET'] },
  async ({ request, params }) => {
    const auth = await requireRole(request, SITE_READ_ROLES);
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const id = validateDbId(params.id, 'id');
    const site = await loadSite(id);
    if (!site || site.deletedAt) throw new ApiError('NOT_FOUND', 'Eser bulunamadı.');

    const cityAuth = await requireSessionCityAccess(request, auth.session, site.cityId);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    return NextResponse.json({ site });
  },
);

export const PATCH = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['PATCH'] },
  async ({ request, params, body, requestContext }) => {
    // TRANSLATOR bu endpoint'e erişebilir ama alan kümesi kısıtlıdır.
    const translatorRoles = [...SITE_WRITE_ROLES, 'TRANSLATOR'] as const;
    const auth = await requireRole(request, translatorRoles, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const id = validateDbId(params.id, 'id');
    if (!body) throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    rejectUnknownFields(body, PATCH_ALLOWED_FIELDS);

    const site = await loadSite(id);
    if (!site || site.deletedAt) throw new ApiError('NOT_FOUND', 'Eser bulunamadı.');

    const cityAuth = await requireSessionCityAccess(request, auth.session, site.cityId);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const translatorDenied = await rejectTranslatorFieldEscalation(
      auth.session.adminUserId,
      auth.session.user.role,
      body,
      site.cityId,
      requestContext,
    );
    if (translatorDenied) return translatorDenied;

    // ---- Publish geçişi ayrı yetki ister (§5.2) ----
    const published = optionalBoolean(body, 'published');
    if (published !== undefined && published !== site.published) {
      const publishAuth = await requireRole(request, PUBLISH_ROLES, {
        mutation: true,
        cityId: site.cityId,
      });
      if (!publishAuth.ok) {
        const error = requireRoleErrorResponse(publishAuth);
        return NextResponse.json(error.body, { status: error.status });
      }
    }

    // ---- Alan doğrulama (kısmi) ----
    const data: Record<string, unknown> = {};

    if (body.slug !== undefined) {
      const slug = optionalBoundedString(body, 'slug', { max: 100 });
      if (slug === null || slug === undefined || !isValidSlugFormat(slug)) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz eser tanımlayıcısı.', {
          details: { fields: [{ field: 'slug', reason: 'geçersiz slug biçimi' }] },
        });
      }
      if (slug !== site.slug) {
        const clash = await prisma.site.findUnique({
          where: { cityId_slug: { cityId: site.cityId, slug } },
          select: { id: true },
        });
        if (clash && clash.id !== site.id) {
          throw new ApiError('VALIDATION_ERROR', 'Bu slug bu şehirde zaten kullanımda.', {
            status: 409,
          });
        }
      }
      data.slug = slug;
    }

    for (const field of [
      'name',
      'shortDescription',
      'longDescription',
      'story',
      'childDescription',
    ] as const) {
      const value = optionalTranslations(body, field);
      if (value !== undefined) {
        if (value === null && field === 'name') {
          throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
            details: { fields: [{ field, reason: 'zorunlu alan temizlenemez' }] },
          });
        }
        if (value !== null) data[field] = value;
        else data[field] = Prisma.DbNull;
      }
    }

    const alternativeNames = optionalStringArray(body, 'alternativeNames', {
      maxItems: 20,
      maxItemLength: 100,
    });
    if (alternativeNames !== undefined) data.alternativeNames = alternativeNames;

    const category = optionalBoundedString(body, 'category', { max: 50 });
    if (category !== undefined) {
      if (category === null) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: 'category', reason: 'zorunlu alan temizlenemez' }] },
        });
      }
      data.category = category;
    }

    const periods = optionalStringArray(body, 'periods', { maxItems: 10, maxItemLength: 50 });
    if (periods !== undefined) data.periods = periods;

    const lat = optionalNumber(body, 'lat', { min: -90, max: 90 });
    const lng = optionalNumber(body, 'lng', { min: -180, max: 180 });

    const address = optionalBoundedString(body, 'address', { max: 300 });
    if (address !== undefined) data.address = address;

    const visitDurationMin = optionalInt(body, 'visitDurationMin', { min: 1, max: 1440 });
    if (visitDurationMin !== undefined) data.visitDurationMin = visitDurationMin;

    const openingHours = optionalOpeningHours(body, 'openingHours');
    if (openingHours !== undefined) {
      data.openingHours = openingHours === null ? Prisma.DbNull : openingHours;
    }

    const accessibility = optionalJsonRecord(body, 'accessibility', {
      maxKeys: 20,
      maxValueLength: 200,
    });
    if (accessibility !== undefined) {
      data.accessibility = accessibility === null ? Prisma.DbNull : accessibility;
    }

    const restorationStatusRaw = optionalBoundedString(body, 'restorationStatus', { max: 20 });
    if (restorationStatusRaw !== undefined && restorationStatusRaw !== null) {
      if (!(RESTORATION_STATUSES as readonly string[]).includes(restorationStatusRaw)) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: 'restorationStatus', reason: 'izin verilmeyen değer' }] },
        });
      }
      data.restorationStatus = restorationStatusRaw as RestorationStatus;
    }

    const priority = optionalInt(body, 'priority', { min: 0, max: 100 });
    if (priority !== undefined) data.priority = priority;

    const featured = optionalBoolean(body, 'featured');
    if (featured !== undefined) data.featured = featured;

    const metaTitle = optionalBoundedString(body, 'metaTitle', { max: 200 });
    if (metaTitle !== undefined) data.metaTitle = metaTitle;
    const metaDescription = optionalBoundedString(body, 'metaDescription', { max: 500 });
    if (metaDescription !== undefined) data.metaDescription = metaDescription;

    const coverImage = optionalHttpUrl(body, 'coverImage');
    if (coverImage !== undefined) data.coverImage = coverImage;

    const gallery = optionalHttpUrlArray(body, 'gallery', { maxItems: 30 });
    if (gallery !== undefined) data.gallery = gallery;

    if (published !== undefined) {
      data.published = published;
      data.publishedAt = published ? new Date() : null;
    }

    // ---- §5.4: konum bbox dışına taşınıyorsa override gerekçesi ZORUNLU ----
    let locationOverrideReason: string | undefined;
    const nextLat = lat ?? site.lat;
    const nextLng = lng ?? site.lng;
    if (
      (lat !== undefined || lng !== undefined) &&
      (nextLat !== site.lat || nextLng !== site.lng)
    ) {
      const city = await prisma.city.findUnique({
        where: { id: site.cityId },
        select: { boundingBox: true },
      });
      if (city && !isInsideBoundingBox(nextLat, nextLng, city.boundingBox)) {
        locationOverrideReason =
          optionalBoundedString(body, 'locationOverrideReason', { min: 10, max: 500 }) ??
          undefined;
        if (!locationOverrideReason) {
          throw new ApiError('VALIDATION_ERROR', 'Konum şehir sınırları dışında.', {
            details: {
              fields: [
                {
                  field: 'locationOverrideReason',
                  reason:
                    'konum şehir boundingBox dışına taşınıyor: override için en az 10 karakter gerekçe zorunludur',
                },
              ],
            },
          });
        }
      }
    }
    if (lat !== undefined) data.lat = lat;
    if (lng !== undefined) data.lng = lng;

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ id: site.id, unchanged: true });
    }
    const changedFields = Object.keys(data);
    data.updatedBy = auth.session.adminUserId;

    // ---- Güncelleme ----
    await prisma.site.update({ where: { id: site.id }, data });

    // ---- Audit: publish geçişi → publish/unpublish; değilse update ----
    const publishTransition = published !== undefined && published !== site.published;
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: publishTransition
        ? published
          ? AUDIT_ACTIONS.PUBLISH
          : AUDIT_ACTIONS.UNPUBLISH
        : AUDIT_ACTIONS.UPDATE,
      entityType: 'site',
      entityId: site.id,
      cityId: site.cityId,
      beforeData: {
        slug: site.slug,
        published: site.published,
        ...(publishTransition ? {} : { changedFields }),
      },
      afterData: publishTransition
        ? { published }
        : {
            changedFields,
            ...(locationOverrideReason !== undefined
              ? { locationOutsideBoundingBox: true, locationOverrideReason }
              : {}),
          },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      // Fail-closed: audit'siz mutasyon yok — önceki değerlere dönüş.
      // Nullable Json alanları için Prisma.JsonNull kullanılır.
      await prisma.site
        .update({
          where: { id: site.id },
          data: {
            slug: site.slug,
            name: site.name,
            alternativeNames: site.alternativeNames,
            category: site.category,
            periods: site.periods,
            shortDescription: site.shortDescription ?? Prisma.JsonNull,
            longDescription: site.longDescription ?? Prisma.JsonNull,
            story: site.story ?? Prisma.JsonNull,
            childDescription: site.childDescription ?? Prisma.JsonNull,
            lat: site.lat,
            lng: site.lng,
            address: site.address,
            visitDurationMin: site.visitDurationMin,
            openingHours: site.openingHours ?? Prisma.JsonNull,
            accessibility: site.accessibility ?? Prisma.JsonNull,
            restorationStatus: site.restorationStatus,
            priority: site.priority,
            featured: site.featured,
            published: site.published,
            publishedAt: site.publishedAt,
            metaTitle: site.metaTitle,
            metaDescription: site.metaDescription,
            coverImage: site.coverImage,
            gallery: site.gallery,
          },
        })
        .catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Eser güncellenemedi.');
    }

    return NextResponse.json({
      id: site.id,
      ...(locationOverrideReason !== undefined
        ? { warnings: ['locationOutsideBoundingBox'] }
        : {}),
    });
  },
);

export const DELETE = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['DELETE'] },
  async ({ request, params, requestContext }) => {
    // Editor silemez (§5.1) — SITE_DELETE_ROLES (DB lookup öncesi faz-1).
    const auth = await requireRole(request, SITE_DELETE_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const id = validateDbId(params.id, 'id');
    const site = await loadSite(id);
    if (!site || site.deletedAt) throw new ApiError('NOT_FOUND', 'Eser bulunamadı.');

    const cityAuth = await requireSessionCityAccess(request, auth.session, site.cityId);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- SOFT DELETE (§5.4/ADR-0009): deletedAt + yayın dışı ----
    await prisma.site.update({
      where: { id: site.id },
      data: { deletedAt: new Date(), published: PUBLISH_OFF, publishedAt: null },
    });

    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: AUDIT_ACTIONS.DELETE,
      entityType: 'site',
      entityId: site.id,
      cityId: site.cityId,
      beforeData: { slug: site.slug, published: site.published },
      afterData: { mode: 'soft-delete', deletedAt: new Date().toISOString() },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      // Fail-closed: soft-delete'i geri al.
      await prisma.site
        .update({
          where: { id: site.id },
          data: {
            deletedAt: null,
            published: site.published ? PUBLISH_ON : PUBLISH_OFF,
            publishedAt: site.publishedAt,
          },
        })
        .catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Eser silinemedi.');
    }

    return NextResponse.json({ id: site.id, deleted: true, mode: 'soft-delete' });
  },
);
