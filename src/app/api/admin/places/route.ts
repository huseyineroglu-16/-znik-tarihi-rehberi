import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { requireRole, requireRoleErrorResponse } from '@/lib/auth/requireRole';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { ApiError } from '@/lib/api-security/safeError';
import {
  rejectUnknownFields,
  validateEnumValue,
  validatePagination,
  validateDbId,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { PLACE_CATEGORIES } from '@/lib/sponsors/ranking';
import { cityScopeWhere, resolveCityScope } from '../__shared__/city-scope';
import { PUBLISH_ON } from '../__shared__/json-fields';
import {
  PLACE_READ_ROLES,
  PLACE_WRITE_ROLES,
  PUBLISH_ROLES,
} from '../__shared__/roles';
import {
  parsePlaceBody,
  placeDataFromValues,
  PLACE_CREATE_ALLOWED_FIELDS,
} from './place-validation';

/**
 * GET/POST /api/admin/places (spec §8.4, §5.4 "Mekanlar & Sponsorluklar",
 * §7.8).
 *
 * GET: PLACE_READ_ROLES (Sponsor Manager dahil — mekan yüzeyi onundadır)
 * + cityAccess kapsamı; soft-delete edilmiş mekanlar listede YOK (§5.4).
 *
 * POST: PLACE_WRITE_ROLES + CSRF + cityAccess. Alan doğrulaması TEK
 * kaynak place-validation.ts'tedir (PATCH ile paylaşılır — kopya YOK):
 * kategori §12.2 whitelist'i (ranking.ts PLACE_CATEGORIES); phone
 * normalize (§7.8); website/menuUrl/instagram yalnızca http/https (§9.5
 * — javascript:/data:/file: RED); published=true yalnız PUBLISH_ROLES
 * (§5.2).
 */

const PLACE_LIST_SELECT = {
  id: true,
  cityId: true,
  slug: true,
  name: true,
  category: true,
  tags: true,
  lat: true,
  lng: true,
  phone: true,
  website: true,
  published: PUBLISH_ON,
  moderationStatus: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const GET = withApiHandler(
  { rateLimit: 'adminMutation', methods: ['GET'] },
  async ({ request, searchParams }) => {
    const auth = await requireRole(request, PLACE_READ_ROLES);
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const { page, pageSize } = validatePagination(searchParams);

    const explicitCityId = searchParams.has('cityId')
      ? validateDbId(searchParams.get('cityId'), 'cityId')
      : undefined;
    const category = searchParams.has('category')
      ? validateEnumValue(searchParams.get('category'), 'category', PLACE_CATEGORIES)
      : undefined;

    const scope = await resolveCityScope(
      auth.session.adminUserId,
      auth.session.user.role,
    );
    const scoped = cityScopeWhere(scope, explicitCityId);
    if (scoped.forbidden) {
      const error = requireRoleErrorResponse({
        ok: false,
        status: 403,
        code: 'FORBIDDEN_CITY',
      });
      return NextResponse.json(error.body, { status: error.status });
    }

    const where = {
      ...scoped.where,
      deletedAt: null, // soft-delete edilmiş mekanlar listede YOK (§5.4)
      ...(category !== undefined ? { category } : {}),
    };
    const [places, total] = await Promise.all([
      prisma.place.findMany({
        where,
        select: PLACE_LIST_SELECT,
        orderBy: { slug: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.place.count({ where }),
    ]);

    return NextResponse.json({
      places,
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
    rejectUnknownFields(body, PLACE_CREATE_ALLOWED_FIELDS);

    // ---- Faz 1: rol + CSRF (DB dokunuşundan ÖNCE) ----
    const auth = await requireRole(request, PLACE_WRITE_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- Alan doğrulama (TEK kaynak: place-validation.ts) ----
    const cityId = validateDbId(body.cityId, 'cityId');
    const values = parsePlaceBody(body, 'create');
    const published = values.published ?? false;

    // ---- Şehir + Faz 2: cityAccess ----
    const city = await prisma.city.findUnique({
      where: { id: cityId },
      select: { id: true },
    });
    if (!city) throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');

    const cityAuth = await requireRole(request, PLACE_WRITE_ROLES, {
      mutation: true,
      cityId: city.id,
    });
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- Publish ayrı yetki (§5.2): SPONSOR_MANAGER publish EDEMEZ ----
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

    // ---- slug şehir içinde unique ----
    const clash = await prisma.place.findUnique({
      where: { cityId_slug: { cityId: city.id, slug: values.slug } },
      select: { id: true },
    });
    if (clash) {
      throw new ApiError('VALIDATION_ERROR', 'Bu slug bu şehirde zaten kullanımda.', {
        status: 409,
      });
    }

    // ---- Kayıt ----
    const created = await prisma.place.create({
      data: {
        ...placeDataFromValues(
          {
            ...values,
            familyFriendly: values.familyFriendly ?? false,
            outdoor: values.outdoor ?? false,
            indoor: values.indoor ?? false,
            toilet: values.toilet ?? false,
            parking: values.parking ?? false,
            published,
          },
          { omitNulls: true },
        ),
        // Zorunlu alanlar tipte garanti (parsePlaceBody 'create' sözleşmesi)
        slug: values.slug,
        name: values.name as object,
        category: values.category,
        lat: values.lat,
        lng: values.lng,
        cityId: city.id,
        publishedAt: published ? new Date() : null,
        createdBy: auth.session.adminUserId,
        updatedBy: auth.session.adminUserId,
      },
      select: { id: true, slug: true },
    });

    // ---- CREATE audit (fail-closed) ----
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'place',
      entityId: created.id,
      cityId: city.id,
      afterData: { slug: values.slug, category: values.category, published },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      await prisma.place.delete({ where: { id: created.id } }).catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Mekan oluşturulamadı.');
    }

    return NextResponse.json({ id: created.id, slug: created.slug, published }, {
      status: 201,
    });
  },
);
