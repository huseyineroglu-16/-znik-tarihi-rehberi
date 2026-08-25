import { NextResponse } from 'next/server';
import type { TransportMode } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { requireRole, requireRoleErrorResponse } from '@/lib/auth/requireRole';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { ApiError } from '@/lib/api-security/safeError';
import { rejectUnknownFields, validateDbId } from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { isValidRouteSlug } from '@/lib/seo/slugs';
import {
  optionalBoolean,
  optionalBoundedString,
  optionalInt,
  optionalTranslations,
  PUBLISH_ON,
} from '../../__shared__/json-fields';
import {
  PUBLISH_ROLES,
  ROUTE_READ_ROLES,
  ROUTE_TRANSLATOR_FIELDS,
  ROUTE_WRITE_ROLES,
} from '../../__shared__/roles';
import { validateRouteStops } from '../../__shared__/route-stops';

/**
 * GET/PATCH /api/admin/routes/{id} (spec §8.4, §5.4, §7.10).
 *
 * PATCH: ROUTE_WRITE_ROLES + TRANSLATOR (yalnız ROUTE_TRANSLATOR_FIELDS —
 * §21.2); published geçişi PUBLISH_ROLES; published=true için description
 * (body'deki veya mevcut) ZORUNLU (§5.4); stops tamamen değiştirilir
 * (deleteMany + createMany) ve aynı-şehir + sıralı order doğrulanır.
 */

const TRANSPORT_MODES = ['walking', 'car', 'bike'] as const;

const PATCH_ALLOWED_FIELDS = [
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

const ROUTE_SELECT = {
  id: true,
  cityId: true,
  slug: true,
  name: true,
  description: true,
  theme: true,
  transport: true,
  durationMin: true,
  difficulty: true,
  accessible: true,
  featured: true,
  published: PUBLISH_ON,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  stops: {
    orderBy: { order: 'asc' as const },
    select: {
      id: true,
      siteId: true,
      placeId: true,
      photoPointId: true,
      order: true,
      visitTimeMin: true,
      note: true,
    },
  },
} as const;

interface RouteRecord {
  id: string;
  cityId: string;
  slug: string;
  name: object;
  description: object | null;
  theme: string | null;
  transport: TransportMode;
  durationMin: number | null;
  difficulty: string | null;
  accessible: boolean;
  featured: boolean;
  published: boolean;
  publishedAt: Date | null;
  stops: Array<{
    id: string;
    siteId: string | null;
    placeId: string | null;
    photoPointId: string | null;
    order: number;
    visitTimeMin: number | null;
    note: object | null;
  }>;
}

async function loadRoute(id: string): Promise<RouteRecord | null> {
  return (prisma.routeTemplate.findUnique({
    where: { id },
    select: ROUTE_SELECT,
  }) as unknown as Promise<RouteRecord | null>);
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
  const attempted = Object.keys(body).filter((key) => !ROUTE_TRANSLATOR_FIELDS.has(key));
  if (attempted.length === 0) return null;
  await writeAuditLog({
    actorId: adminUserId,
    action: AUDIT_ACTIONS.FAILED_AUTHORIZATION,
    entityType: 'route',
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
    const id = validateDbId(params.id, 'id');
    const route = await loadRoute(id);
    if (!route) throw new ApiError('NOT_FOUND', 'Rota bulunamadı.');

    const auth = await requireRole(request, ROUTE_READ_ROLES, { cityId: route.cityId });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    return NextResponse.json({ route });
  },
);

export const PATCH = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['PATCH'], maxBodyBytes: 64 * 1024 },
  async ({ request, params, body, requestContext }) => {
    const id = validateDbId(params.id, 'id');
    if (!body) throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    rejectUnknownFields(body, PATCH_ALLOWED_FIELDS);

    const route = await loadRoute(id);
    if (!route) throw new ApiError('NOT_FOUND', 'Rota bulunamadı.');

    const translatorRoles = [...ROUTE_WRITE_ROLES, 'TRANSLATOR'] as const;
    const auth = await requireRole(request, translatorRoles, {
      mutation: true,
      cityId: route.cityId,
    });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const translatorDenied = await rejectTranslatorFieldEscalation(
      auth.session.adminUserId,
      auth.session.user.role,
      body,
      route.cityId,
      requestContext,
    );
    if (translatorDenied) return translatorDenied;

    // ---- Publish geçişi ayrı yetki ister (§5.2) ----
    const published = optionalBoolean(body, 'published');
    if (published !== undefined && published !== route.published) {
      const publishAuth = await requireRole(request, PUBLISH_ROLES, {
        mutation: true,
        cityId: route.cityId,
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
      if (slug === null || slug === undefined || !isValidRouteSlug(slug)) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz rota tanımlayıcısı.', {
          details: { fields: [{ field: 'slug', reason: 'geçersiz slug biçimi' }] },
        });
      }
      if (slug !== route.slug) {
        const clash = await prisma.routeTemplate.findUnique({
          where: { cityId_slug: { cityId: route.cityId, slug } },
          select: { id: true },
        });
        if (clash && clash.id !== route.id) {
          throw new ApiError('VALIDATION_ERROR', 'Bu slug bu şehirde zaten kullanımda.', {
            status: 409,
          });
        }
      }
      data.slug = slug;
    }

    const name = optionalTranslations(body, 'name');
    if (name !== undefined) {
      if (name === null) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: 'name', reason: 'zorunlu alan temizlenemez' }] },
        });
      }
      data.name = name;
    }

    const description = optionalTranslations(body, 'description');
    if (description !== undefined) data.description = description;

    const theme = optionalBoundedString(body, 'theme', { max: 50 });
    if (theme !== undefined) data.theme = theme;

    if (body.transport !== undefined) {
      const transport = optionalBoundedString(body, 'transport', { max: 10 });
      if (
        transport === null || transport === undefined ||
        !(TRANSPORT_MODES as readonly string[]).includes(transport)
      ) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz ulaşım türü.', {
          details: { fields: [{ field: 'transport', reason: 'walking|car|bike bekleniyor' }] },
        });
      }
      data.transport = transport as TransportMode;
    }

    const durationMin = optionalInt(body, 'durationMin', { min: 1, max: 1440 });
    if (durationMin !== undefined) data.durationMin = durationMin;

    const difficulty = optionalBoundedString(body, 'difficulty', { max: 20 });
    if (difficulty !== undefined) data.difficulty = difficulty;

    const accessible = optionalBoolean(body, 'accessible');
    if (accessible !== undefined) data.accessible = accessible;

    const featured = optionalBoolean(body, 'featured');
    if (featured !== undefined) data.featured = featured;

    if (published !== undefined) {
      data.published = published;
      data.publishedAt = published ? new Date() : null;
    }

    // ---- §5.4: published rota için description ZORUNLU (birleşik kontrol) ----
    const nextPublished = (data.published as boolean | undefined) ?? route.published;
    const nextDescription =
      (data.description as object | null | undefined) ?? route.description;
    if (nextPublished && (nextDescription === null || nextDescription === undefined)) {
      throw new ApiError('VALIDATION_ERROR', 'Yayınlanmış rota için açıklama zorunludur.', {
        details: { fields: [{ field: 'description', reason: 'published=true için zorunlu' }] },
      });
    }

    // ---- Duraklar (tam değiştirme; aynı şehir + sıralı order) ----
    let validatedStops: Awaited<ReturnType<typeof validateRouteStops>> | undefined;
    if (body.stops !== undefined) {
      validatedStops = await validateRouteStops(body.stops, route.cityId);
    }

    if (
      Object.keys(data).length === 0 &&
      validatedStops === undefined
    ) {
      return NextResponse.json({ id: route.id, unchanged: true });
    }

    // ---- Güncelleme ----
    if (Object.keys(data).length > 0) {
      await prisma.routeTemplate.update({
        where: { id: route.id },
        data: { ...data, updatedBy: auth.session.adminUserId },
      });
    }
    if (validatedStops !== undefined) {
      await prisma.routeStop.deleteMany({ where: { routeId: route.id } });
      if (validatedStops.length > 0) {
        await prisma.routeStop.createMany({
          data: validatedStops.map((stop) => ({
            routeId: route.id,
            siteId: stop.siteId ?? null,
            placeId: stop.placeId ?? null,
            photoPointId: stop.photoPointId ?? null,
            order: stop.order,
            ...(stop.visitTimeMin !== undefined ? { visitTimeMin: stop.visitTimeMin } : {}),
            ...(stop.note !== undefined ? { note: stop.note } : {}),
          })),
        });
      }
    }

    // ---- Audit: publish geçişi → publish/unpublish; değilse update ----
    const publishTransition = published !== undefined && published !== route.published;
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: publishTransition
        ? published
          ? AUDIT_ACTIONS.PUBLISH
          : AUDIT_ACTIONS.UNPUBLISH
        : AUDIT_ACTIONS.UPDATE,
      entityType: 'route',
      entityId: route.id,
      cityId: route.cityId,
      beforeData: {
        slug: route.slug,
        published: route.published,
        stopCount: route.stops.length,
        ...(publishTransition ? {} : { changedFields: Object.keys(data) }),
      },
      afterData: publishTransition
        ? { published }
        : {
            changedFields: Object.keys(data),
            ...(validatedStops !== undefined
              ? { stopsReplaced: true, stopCount: validatedStops.length }
              : {}),
          },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      // Fail-closed: alanlar + duraklar önceki haline döner (best-effort).
      await prisma.routeTemplate
        .update({
          where: { id: route.id },
          data: {
            slug: route.slug,
            name: route.name,
            description: route.description ?? Prisma.JsonNull,
            theme: route.theme,
            transport: route.transport,
            durationMin: route.durationMin,
            difficulty: route.difficulty,
            accessible: route.accessible,
            featured: route.featured,
            published: route.published,
            publishedAt: route.publishedAt,
            updatedBy: auth.session.adminUserId,
          },
        })
        .catch(() => undefined);
      if (validatedStops !== undefined) {
        await prisma.routeStop.deleteMany({ where: { routeId: route.id } }).catch(() => undefined);
        if (route.stops.length > 0) {
          await prisma.routeStop
            .createMany({
              data: route.stops.map((stop) => ({
                routeId: route.id,
                siteId: stop.siteId,
                placeId: stop.placeId,
                photoPointId: stop.photoPointId,
                order: stop.order,
                ...(stop.visitTimeMin !== null ? { visitTimeMin: stop.visitTimeMin } : {}),
                ...(stop.note !== null ? { note: stop.note as object } : {}),
              })),
            })
            .catch(() => undefined);
        }
      }
      throw new ApiError('INTERNAL_ERROR', 'Rota güncellenemedi.');
    }

    return NextResponse.json({ id: route.id });
  },
);
