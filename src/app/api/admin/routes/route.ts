import { NextResponse } from 'next/server';
import type { TransportMode } from '@prisma/client';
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
import { isValidRouteSlug } from '@/lib/seo/slugs';
import { cityScopeWhere, resolveCityScope } from '../__shared__/city-scope';
import {
  optionalBoolean,
  optionalBoundedString,
  optionalInt,
  optionalTranslations,
  PUBLISH_ON,
  requireBoundedString,
  requireTranslations,
  sanitizeTranslations,
} from '../__shared__/json-fields';
import {
  PUBLISH_ROLES,
  ROUTE_READ_ROLES,
  ROUTE_WRITE_ROLES,
} from '../__shared__/roles';
import { validateRouteStops } from '../__shared__/route-stops';

/**
 * GET/POST /api/admin/routes (spec §8.4, §5.4 "Rota Yönetimi", §7.10).
 *
 * GET: ROUTE_READ_ROLES + cityAccess kapsamı.
 * POST: ROUTE_WRITE_ROLES + CSRF + cityAccess. transport whitelist
 * (walking|car|bike — TransportMode enum); duraklar aynı şehirde + order
 * sıralı (route-stops.ts); published rota için description ZORUNLU (§5.4);
 * published=true yalnız PUBLISH_ROLES (§5.2 Editor publish EDEMEZ).
 */

const TRANSPORT_MODES = ['walking', 'car', 'bike'] as const;

const POST_ALLOWED_FIELDS = [
  'cityId',
  'slug',
  'name',
  'description',
  'theme',
  'transport',
  'durationMin',
  'difficulty',
  'accessible',
  'featured',
  'published',
  'stops',
] as const;

const ROUTE_LIST_SELECT = {
  id: true,
  cityId: true,
  slug: true,
  name: true,
  theme: true,
  transport: true,
  durationMin: true,
  difficulty: true,
  accessible: true,
  featured: true,
  published: PUBLISH_ON,
  createdAt: true,
  updatedAt: true,
  _count: { select: { stops: true } },
} as const;

export const GET = withApiHandler(
  { rateLimit: 'adminMutation', methods: ['GET'] },
  async ({ request, searchParams }) => {
    const auth = await requireRole(request, ROUTE_READ_ROLES);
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
      const error = requireRoleErrorResponse({
        ok: false,
        status: 403,
        code: 'FORBIDDEN_CITY',
      });
      return NextResponse.json(error.body, { status: error.status });
    }

    const [routes, total] = await Promise.all([
      prisma.routeTemplate.findMany({
        where: scoped.where,
        select: ROUTE_LIST_SELECT,
        orderBy: { slug: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.routeTemplate.count({ where: scoped.where }),
    ]);

    return NextResponse.json({
      routes,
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
  { rateLimit: 'adminMutation', methods: ['POST'], maxBodyBytes: 64 * 1024 },
  async ({ request, body, requestContext }) => {
    if (!body) throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    rejectUnknownFields(body, POST_ALLOWED_FIELDS);

    // ---- Faz 1: rol + CSRF (DB dokunuşundan ÖNCE) ----
    const auth = await requireRole(request, ROUTE_WRITE_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- Alan doğrulama ----
    const cityId = validateDbId(body.cityId, 'cityId');
    const slug = requireBoundedString(body, 'slug', { max: 100 });
    if (!isValidRouteSlug(slug)) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz rota tanımlayıcısı.', {
        details: { fields: [{ field: 'slug', reason: 'geçersiz slug biçimi' }] },
      });
    }
    const name = sanitizeTranslations(requireTranslations(body, 'name'));
    const description = optionalTranslations(body, 'description');
    const theme = optionalBoundedString(body, 'theme', { max: 50 });
    const transportRaw = optionalBoundedString(body, 'transport', { max: 10 }) ?? 'walking';
    if (!(TRANSPORT_MODES as readonly string[]).includes(transportRaw)) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz ulaşım türü.', {
        details: { fields: [{ field: 'transport', reason: 'walking|car|bike bekleniyor' }] },
      });
    }
    const transport = transportRaw.toUpperCase() as TransportMode;
    const durationMin = optionalInt(body, 'durationMin', { min: 1, max: 1440 });
    const difficulty = optionalBoundedString(body, 'difficulty', { max: 20 });
    const accessible = optionalBoolean(body, 'accessible') ?? false;
    const featured = optionalBoolean(body, 'featured') ?? false;
    const published = optionalBoolean(body, 'published') ?? false;

    // §5.4: published rota için description ZORUNLU.
    if (published && (description === undefined || description === null)) {
      throw new ApiError('VALIDATION_ERROR', 'Yayınlanmış rota için açıklama zorunludur.', {
        details: { fields: [{ field: 'description', reason: 'published=true için zorunlu' }] },
      });
    }

    // ---- Şehir + Faz 2: cityAccess ----
    const city = await prisma.city.findUnique({
      where: { id: cityId },
      select: { id: true },
    });
    if (!city) throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');

    const cityAuth = await requireRole(request, ROUTE_WRITE_ROLES, {
      mutation: true,
      cityId: city.id,
    });
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- Publish ayrı yetki (§5.2) ----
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

    // ---- Duraklar (aynı şehir + sıralı order; route-stops.ts) ----
    const stops = body.stops !== undefined
      ? await validateRouteStops(body.stops, city.id)
      : [];

    // ---- slug şehir içinde unique ----
    const clash = await prisma.routeTemplate.findUnique({
      where: { cityId_slug: { cityId: city.id, slug } },
      select: { id: true },
    });
    if (clash) {
      throw new ApiError('VALIDATION_ERROR', 'Bu slug bu şehirde zaten kullanımda.', {
        status: 409,
      });
    }

    // ---- Kayıt (duraklar nested create — tek işlem) ----
    const created = await prisma.routeTemplate.create({
      data: {
        cityId: city.id,
        slug,
        name: name as object,
        ...(description !== undefined && description !== null
          ? { description: description as object }
          : {}),
        ...(theme !== undefined && theme !== null ? { theme } : {}),
        transport,
        ...(durationMin !== undefined ? { durationMin } : {}),
        ...(difficulty !== undefined && difficulty !== null ? { difficulty } : {}),
        accessible,
        featured,
        published,
        publishedAt: published ? new Date() : null,
        ...(stops.length > 0
          ? {
              stops: {
                create: stops.map((stop) => ({
                  siteId: stop.siteId,
                  placeId: stop.placeId,
                  photoPointId: stop.photoPointId,
                  order: stop.order,
                  ...(stop.visitTimeMin !== undefined ? { visitTimeMin: stop.visitTimeMin } : {}),
                  ...(stop.note !== undefined ? { note: stop.note } : {}),
                })),
              },
            }
          : {}),
        createdBy: auth.session.adminUserId,
        updatedBy: auth.session.adminUserId,
      },
      select: { id: true, slug: true },
    });

    // ---- CREATE audit (fail-closed) ----
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'route',
      entityId: created.id,
      cityId: city.id,
      afterData: {
        slug,
        transport,
        published,
        stopCount: stops.length,
      },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      // Fail-closed: duraklar + rota temizlenir.
      await prisma.routeStop.deleteMany({ where: { routeId: created.id } }).catch(() => undefined);
      await prisma.routeTemplate.delete({ where: { id: created.id } }).catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Rota oluşturulamadı.');
    }

    return NextResponse.json(
      { id: created.id, slug: created.slug, published, stopCount: stops.length },
      { status: 201 },
    );
  },
);
