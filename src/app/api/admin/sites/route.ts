import { NextResponse } from 'next/server';
import type { RestorationStatus } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { requireRole, requireRoleErrorResponse } from '@/lib/auth/requireRole';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { ApiError } from '@/lib/api-security/safeError';
import {
  rejectUnknownFields,
  validatePagination,
  validateDbId,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { isValidSlugFormat } from '@/lib/seo/slugs';
import { cityScopeWhere, resolveCityScope } from '../__shared__/city-scope';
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
  PUBLISH_ON,
  requireBoundedString,
  requireTranslations,
  sanitizeTranslations,
  isInsideBoundingBox,
} from '../__shared__/json-fields';
import {
  PUBLISH_ROLES,
  SITE_READ_ROLES,
  SITE_WRITE_ROLES,
} from '../__shared__/roles';

/**
 * GET/POST /api/admin/sites (spec §8.4, §5.4 "Eser Yönetimi", §7.4).
 *
 * GET: SITE_READ_ROLES + cityAccess kapsamı (SUPER_ADMIN tümü). SPONSOR_MANAGER
 * ve ANALYST eser yüzeyinden YALITILMIŞTIR (§5.1 "Sponsor Manager tarihi
 * içerikleri değiştiremez"; §21.2 "Sponsor Manager sites 403").
 *
 * POST: SITE_WRITE_ROLES + CSRF + cityAccess. slug şehir içinde unique;
 * lat/lng WGS84; konum şehir bbox DIŞINDAYSAYSA `locationOverrideReason`
 * ZORUNLU ve gerekçe audit'e yazılır (§5.4 override gerekçesi).
 */

const POST_ALLOWED_FIELDS = [
  'cityId',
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
  // §5.4: konum bbox dışındaysa ZORUNLU override gerekçesi
  'locationOverrideReason',
] as const;

const RESTORATION_STATUSES = ['NONE', 'IN_PROGRESS', 'PLANNED', 'COMPLETED'] as const;

const SITE_LIST_SELECT = {
  id: true,
  cityId: true,
  slug: true,
  name: true,
  category: true,
  periods: true,
  lat: true,
  lng: true,
  featured: true,
  published: PUBLISH_ON,
  moderationStatus: true,
  restorationStatus: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const GET = withApiHandler(
  { rateLimit: 'adminMutation', methods: ['GET'] },
  async ({ request, searchParams }) => {
    const auth = await requireRole(request, SITE_READ_ROLES);
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const { page, pageSize } = validatePagination(searchParams);

    const explicitCityId = searchParams.has('cityId')
      ? validateDbId(searchParams.get('cityId'), 'cityId')
      : undefined;
    const scope = await resolveCityScope(
      auth.session.adminUserId,
      auth.session.user.role,
    );
    const scoped = cityScopeWhere(scope, explicitCityId);
    if (scoped.forbidden) {
      // Explicit cityId erişim dışı → varlık sızmadan reddet.
      const error = requireRoleErrorResponse({
        ok: false,
        status: 403,
        code: 'FORBIDDEN_CITY',
      });
      return NextResponse.json(error.body, { status: error.status });
    }

    const where = {
      ...scoped.where,
      deletedAt: null, // soft-delete edilmiş eserler listede YOK (§5.4)
    };
    const [sites, total] = await Promise.all([
      prisma.site.findMany({
        where,
        select: SITE_LIST_SELECT,
        orderBy: { slug: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.site.count({ where }),
    ]);

    return NextResponse.json({
      sites,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  },
);

export const POST = withApiHandler(
  { rateLimit: 'adminMutation', methods: ['POST'] },
  async ({ request, body, requestContext }) => {
    if (!body) throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    rejectUnknownFields(body, POST_ALLOWED_FIELDS);

    // ---- Faz 1: rol + CSRF (DB dokunuşundan ÖNCE — varlık sızdırmaz) ----
    const auth = await requireRole(request, SITE_WRITE_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- Alan doğrulama ----
    const cityId = validateDbId(body.cityId, 'cityId');
    const slug = requireBoundedString(body, 'slug', { max: 100 });
    if (!isValidSlugFormat(slug)) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz eser tanımlayıcısı.', {
        details: { fields: [{ field: 'slug', reason: 'geçersiz slug biçimi' }] },
      });
    }
    const name = sanitizeTranslations(requireTranslations(body, 'name'));
    const category = requireBoundedString(body, 'category', { max: 50 });
    const lat = optionalNumber(body, 'lat', { min: -90, max: 90 });
    if (lat === undefined) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: 'lat', reason: 'zorunlu alan' }] },
      });
    }
    const lng = optionalNumber(body, 'lng', { min: -180, max: 180 });
    if (lng === undefined) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: 'lng', reason: 'zorunlu alan' }] },
      });
    }

    const alternativeNames = optionalStringArray(body, 'alternativeNames', {
      maxItems: 20,
      maxItemLength: 100,
    });
    const periods = optionalStringArray(body, 'periods', { maxItems: 10, maxItemLength: 50 });
    const shortDescription = optionalTranslations(body, 'shortDescription');
    const longDescription = optionalTranslations(body, 'longDescription');
    const story = optionalTranslations(body, 'story');
    const childDescription = optionalTranslations(body, 'childDescription');
    const address = optionalBoundedString(body, 'address', { max: 300 });
    const visitDurationMin = optionalInt(body, 'visitDurationMin', { min: 1, max: 1440 });
    const openingHours = optionalOpeningHours(body, 'openingHours');
    const accessibility = optionalJsonRecord(body, 'accessibility', {
      maxKeys: 20,
      maxValueLength: 200,
    });
    const restorationStatusRaw = optionalBoundedString(body, 'restorationStatus', { max: 20 });
    if (restorationStatusRaw !== undefined && restorationStatusRaw !== null) {
      if (!(RESTORATION_STATUSES as readonly string[]).includes(restorationStatusRaw)) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: 'restorationStatus', reason: 'izin verilmeyen değer' }] },
        });
      }
    }
    const priority = optionalInt(body, 'priority', { min: 0, max: 100 });
    const featured = optionalBoolean(body, 'featured') ?? false;
    const metaTitle = optionalBoundedString(body, 'metaTitle', { max: 200 });
    const metaDescription = optionalBoundedString(body, 'metaDescription', { max: 500 });
    const coverImage = optionalHttpUrl(body, 'coverImage');
    const gallery = optionalHttpUrlArray(body, 'gallery', { maxItems: 30 });
    const published = optionalBoolean(body, 'published') ?? false;

    // ---- Şehir + Faz 2: cityAccess (kanonik requireRole) ----
    const city = await prisma.city.findUnique({
      where: { id: cityId },
      select: { id: true, slug: true, boundingBox: true },
    });
    if (!city) throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');

    const cityAuth = await requireRole(request, SITE_WRITE_ROLES, {
      mutation: true,
      cityId: city.id,
    });
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- Publish yetkisi ayrı kapıdır (§5.2 Editor publish EDEMEZ) ----
    if (published) {
      const publishAuth = await requireRole(request, PUBLISH_ROLES, {
        mutation: true,
        cityId: city.id,
      });
      if (!publishAuth.ok) {
        const error = requireRoleErrorResponse(publishAuth);
        return NextResponse.json(error.body, { status: error.status });
      }
    }

    // ---- §5.4: konum şehir bbox dışı → override gerekçesi ZORUNLU ----
    let locationOverrideReason: string | undefined;
    if (!isInsideBoundingBox(lat, lng, city.boundingBox)) {
      locationOverrideReason = optionalBoundedString(
        body,
        'locationOverrideReason',
        { min: 10, max: 500 },
      ) ?? undefined;
      if (!locationOverrideReason) {
        throw new ApiError('VALIDATION_ERROR', 'Konum şehir sınırları dışında.', {
          details: {
            fields: [
              {
                field: 'locationOverrideReason',
                reason:
                  'konum şehir boundingBox dışında: override için en az 10 karakter gerekçe zorunludur',
              },
            ],
          },
        });
      }
    }

    // ---- slug şehir içinde unique (§5.4) ----
    const clash = await prisma.site.findUnique({
      where: { cityId_slug: { cityId: city.id, slug } },
      select: { id: true },
    });
    if (clash) {
      throw new ApiError('VALIDATION_ERROR', 'Bu slug bu şehirde zaten kullanımda.', {
        status: 409,
      });
    }

    // ---- Kayıt ----
    const created = await prisma.site.create({
      data: {
        cityId: city.id,
        slug,
        name: name as object,
        ...(alternativeNames !== undefined ? { alternativeNames } : {}),
        category,
        ...(periods !== undefined ? { periods } : {}),
        ...(shortDescription !== undefined && shortDescription !== null
          ? { shortDescription: shortDescription as object }
          : {}),
        ...(longDescription !== undefined && longDescription !== null
          ? { longDescription: longDescription as object }
          : {}),
        ...(story !== undefined && story !== null ? { story: story as object } : {}),
        ...(childDescription !== undefined && childDescription !== null
          ? { childDescription: childDescription as object }
          : {}),
        lat,
        lng,
        ...(address !== undefined && address !== null ? { address } : {}),
        ...(visitDurationMin !== undefined ? { visitDurationMin } : {}),
        ...(openingHours !== undefined && openingHours !== null
          ? { openingHours: openingHours as object }
          : {}),
        ...(accessibility !== undefined && accessibility !== null
          ? { accessibility: accessibility as object }
          : {}),
        ...(restorationStatusRaw !== undefined && restorationStatusRaw !== null
          ? { restorationStatus: restorationStatusRaw as RestorationStatus }
          : {}),
        ...(priority !== undefined ? { priority } : {}),
        featured,
        published,
        publishedAt: published ? new Date() : null,
        ...(metaTitle !== undefined && metaTitle !== null ? { metaTitle } : {}),
        ...(metaDescription !== undefined && metaDescription !== null
          ? { metaDescription }
          : {}),
        ...(coverImage !== undefined && coverImage !== null ? { coverImage } : {}),
        ...(gallery !== undefined ? { gallery } : {}),
        createdBy: auth.session.adminUserId,
        updatedBy: auth.session.adminUserId,
      },
      select: { id: true, slug: true },
    });

    // ---- CREATE audit (fail-closed; §5.4 override gerekçesi burada) ----
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'site',
      entityId: created.id,
      cityId: city.id,
      afterData: {
        slug,
        category,
        published,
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
      // Fail-closed: audit'siz mutasyon yok.
      await prisma.site.delete({ where: { id: created.id } }).catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Eser oluşturulamadı.');
    }

    return NextResponse.json(
      {
        id: created.id,
        slug: created.slug,
        published,
        ...(locationOverrideReason !== undefined
          ? { warnings: ['locationOutsideBoundingBox'] }
          : {}),
      },
      { status: 201 },
    );
  },
);
