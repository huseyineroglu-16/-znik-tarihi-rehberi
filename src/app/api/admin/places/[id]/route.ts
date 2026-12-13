import { NextResponse } from 'next/server';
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
import { rejectUnknownFields, validateDbId } from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { PUBLISH_OFF, PUBLISH_ON, optionalBoolean } from '../../__shared__/json-fields';
import {
  PLACE_DELETE_ROLES,
  PLACE_READ_ROLES,
  PLACE_WRITE_ROLES,
  PUBLISH_ROLES,
} from '../../__shared__/roles';
import {
  parsePlaceBody,
  placeDataFromValues,
  PLACE_PATCH_ALLOWED_FIELDS,
} from '../place-validation';

/**
 * PATCH/DELETE /api/admin/places/{id} (spec §8.4, §5.4, §7.8).
 *
 * PATCH: PLACE_WRITE_ROLES (Sponsor Manager dahil — §5.1 "mekan yönetimi")
 * + CSRF + cityAccess (mekanın şehri). Alan doğrulaması TEK kaynak
 * place-validation.ts'ten YENİDEN KULLANILIR (places POST ile aynı
 * kurallar — kopya YOK). published geçişi PUBLISH_ROLES'a özeldir (§5.2
 * — Sponsor Manager publish EDEMEZ). Soft-delete edilmiş mekan 404.
 *
 * DELETE: PLACE_DELETE_ROLES + CSRF + cityAccess. SOFT DELETE —
 * deletedAt + yayın dışı (Site/ADR-0009 pattern'i) + delete audit'i
 * (§5.4). Fail-closed: audit yazılamazsa silme GERİ ALINIR.
 */

const PLACE_SELECT = {
  id: true,
  cityId: true,
  slug: true,
  name: true,
  category: true,
  tags: true,
  description: true,
  lat: true,
  lng: true,
  address: true,
  phone: true,
  website: true,
  menuUrl: true,
  instagram: true,
  priceLevel: true,
  openingHours: true,
  images: true,
  accessibility: true,
  familyFriendly: true,
  outdoor: true,
  indoor: true,
  toilet: true,
  parking: true,
  published: PUBLISH_ON,
  publishedAt: true,
  deletedAt: true,
  updatedBy: true,
} as const;

interface PlaceRecord {
  id: string;
  cityId: string;
  slug: string;
  name: object;
  category: string;
  tags: string[];
  description: object | null;
  lat: number;
  lng: number;
  address: string | null;
  phone: string | null;
  website: string | null;
  menuUrl: string | null;
  instagram: string | null;
  priceLevel: string | null;
  openingHours: object | null;
  images: string[];
  accessibility: object | null;
  familyFriendly: boolean;
  outdoor: boolean;
  indoor: boolean;
  toilet: boolean;
  parking: boolean;
  published: boolean;
  publishedAt: Date | null;
  deletedAt: Date | null;
  updatedBy: string | null;
}

async function loadPlace(id: string): Promise<PlaceRecord | null> {
  return (prisma.place.findUnique({
    where: { id },
    select: PLACE_SELECT,
  }) as unknown as Promise<PlaceRecord | null>);
}

export const GET = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['GET'] },
  async ({ request, params }) => {
    const auth = await requireRole(request, PLACE_READ_ROLES);
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const id = validateDbId(params.id, 'id');
    const place = await loadPlace(id);
    if (!place || place.deletedAt) throw new ApiError('NOT_FOUND', 'Mekan bulunamadı.');

    const cityAuth = await requireSessionCityAccess(request, auth.session, place.cityId);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    return NextResponse.json({ place });
  },
);

export const PATCH = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['PATCH'] },
  async ({ request, params, body, requestContext }) => {
    // ---- Faz-1 yetkilendirme (DB lookup öncesi — 404 existence oracle önleme) ----
    const auth = await requireRole(request, PLACE_WRITE_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const id = validateDbId(params.id, 'id');
    if (!body) throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    rejectUnknownFields(body, PLACE_PATCH_ALLOWED_FIELDS);

    const place = await loadPlace(id);
    if (!place || place.deletedAt) throw new ApiError('NOT_FOUND', 'Mekan bulunamadı.');

    const cityAuth = await requireSessionCityAccess(request, auth.session, place.cityId);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- Publish geçişi ayrı yetki ister (§5.2) ----
    const published = optionalBoolean(body, 'published');
    if (published !== undefined && published !== place.published) {
      const publishAuth = await requireRole(request, PUBLISH_ROLES, {
        mutation: true,
        cityId: place.cityId,
      });
      if (!publishAuth.ok) {
        const error = requireRoleErrorResponse(publishAuth);
        return NextResponse.json(error.body, { status: error.status });
      }
    }

    // ---- Alan doğrulama (TEK kaynak: place-validation.ts — update modu) ----
    const values = parsePlaceBody(body, 'update');

    // ---- slug şehir içinde unique (değiştiyse) ----
    if (values.slug !== undefined && values.slug !== place.slug) {
      const clash = await prisma.place.findUnique({
        where: { cityId_slug: { cityId: place.cityId, slug: values.slug } },
        select: { id: true },
      });
      if (clash && clash.id !== place.id) {
        throw new ApiError('VALIDATION_ERROR', 'Bu slug bu şehirde zaten kullanımda.', {
          status: 409,
        });
      }
    }

    const data: Record<string, unknown> = placeDataFromValues(values);
    if (published !== undefined) {
      data.published = published;
      data.publishedAt = published ? new Date() : null;
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ id: place.id, unchanged: true });
    }
    data.updatedBy = auth.session.adminUserId;

    // ---- Güncelleme ----
    await prisma.place.update({ where: { id: place.id }, data });

    // ---- Audit: publish geçişi → publish/unpublish; değilse update ----
    const publishTransition = published !== undefined && published !== place.published;
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: publishTransition
        ? published
          ? AUDIT_ACTIONS.PUBLISH
          : AUDIT_ACTIONS.UNPUBLISH
        : AUDIT_ACTIONS.UPDATE,
      entityType: 'place',
      entityId: place.id,
      cityId: place.cityId,
      beforeData: {
        slug: place.slug,
        published: place.published,
        ...(publishTransition ? {} : { changedFields: Object.keys(data).filter((f) => f !== 'updatedBy') }),
      },
      afterData: publishTransition
        ? { published }
        : { changedFields: Object.keys(data).filter((f) => f !== 'updatedBy') },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      // Fail-closed: audit'siz mutasyon yok — önceki değerlere dönüş.
      // Nullable Json alanları için Prisma.JsonNull kullanılır.
      await prisma.place
        .update({
          where: { id: place.id },
          data: {
            slug: place.slug,
            name: place.name,
            category: place.category,
            tags: place.tags,
            description: place.description ?? Prisma.JsonNull,
            lat: place.lat,
            lng: place.lng,
            address: place.address,
            phone: place.phone,
            website: place.website,
            menuUrl: place.menuUrl,
            instagram: place.instagram,
            priceLevel: place.priceLevel,
            openingHours: place.openingHours ?? Prisma.JsonNull,
            images: place.images,
            accessibility: place.accessibility ?? Prisma.JsonNull,
            familyFriendly: place.familyFriendly,
            outdoor: place.outdoor,
            indoor: place.indoor,
            toilet: place.toilet,
            parking: place.parking,
            published: place.published,
            publishedAt: place.publishedAt,
            updatedBy: place.updatedBy ?? null,
          },
        })
        .catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Mekan güncellenemedi.');
    }

    return NextResponse.json({ id: place.id });
  },
);

export const DELETE = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['DELETE'] },
  async ({ request, params, requestContext }) => {
    // ---- Faz-1 yetkilendirme (place yönetimi — §5.1 Sponsor Manager dahil) ----
    const auth = await requireRole(request, PLACE_DELETE_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const id = validateDbId(params.id, 'id');
    const place = await loadPlace(id);
    if (!place || place.deletedAt) throw new ApiError('NOT_FOUND', 'Mekan bulunamadı.');

    const cityAuth = await requireSessionCityAccess(request, auth.session, place.cityId);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- SOFT DELETE (§5.4/ADR-0009): deletedAt + yayın dışı ----
    const deletedAt = new Date();
    await prisma.place.update({
      where: { id: place.id },
      data: { deletedAt, published: PUBLISH_OFF, publishedAt: null },
    });

    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: AUDIT_ACTIONS.DELETE,
      entityType: 'place',
      entityId: place.id,
      cityId: place.cityId,
      beforeData: { slug: place.slug, published: place.published },
      afterData: { mode: 'soft-delete', deletedAt: deletedAt.toISOString() },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      // Fail-closed: soft-delete'i geri al.
      await prisma.place
        .update({
          where: { id: place.id },
          data: {
            deletedAt: null,
            published: place.published ? PUBLISH_ON : PUBLISH_OFF,
            publishedAt: place.publishedAt,
          },
        })
        .catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Mekan silinemedi.');
    }

    return NextResponse.json({ id: place.id, deleted: true, mode: 'soft-delete' });
  },
);
