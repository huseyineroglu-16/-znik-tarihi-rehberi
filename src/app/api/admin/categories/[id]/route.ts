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
import { isValidSlugFormat } from '@/lib/seo/slugs';
import { isAllowedCdnUrl } from '@/lib/seo/cdn-assets';
import { CATEGORY_ICON_IDS } from '@/lib/providers/category-icons';
import { optionalBoundedString, requireBoundedString, requireTranslations, sanitizeTranslations } from '../../__shared__/json-fields';
import { CATEGORY_READ_ROLES, CATEGORY_WRITE_ROLES, CATEGORY_DELETE_ROLES } from '../../__shared__/roles';

const PATCH_ALLOWED_FIELDS = ['slug', 'name', 'icon', 'customIconUrl', 'customIconChecksum'] as const;

const CATEGORY_SELECT = {
  id: true, cityId: true, slug: true, name: true, icon: true,
  customIconUrl: true, customIconChecksum: true, createdAt: true, updatedAt: true,
} as const;

interface CategoryRecord {
  id: string; cityId: string; slug: string; name: object; icon: string;
  customIconUrl: string | null; customIconChecksum: string | null; createdAt: Date; updatedAt: Date;
}

async function loadCategory(id: string): Promise<CategoryRecord | null> {
  return prisma.siteCategory.findUnique({ where: { id }, select: CATEGORY_SELECT }) as unknown as Promise<CategoryRecord | null>;
}

export const GET = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['GET'] },
  async ({ request, params }) => {
    const auth = await requireRole(request, CATEGORY_READ_ROLES);
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }
    const id = validateDbId(params.id, 'id');
    const category = await loadCategory(id);
    if (!category) throw new ApiError('NOT_FOUND', 'Kategori bulunamadı.');
    const cityAuth = await requireSessionCityAccess(request, auth.session, category.cityId);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }
    return NextResponse.json({ category });
  },
);

export const PATCH = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['PATCH'] },
  async ({ request, params, body, requestContext }) => {
    const writeRoles = [...CATEGORY_WRITE_ROLES] as const;
    const auth = await requireRole(request, writeRoles, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }
    const id = validateDbId(params.id, 'id');
    if (!body) throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    rejectUnknownFields(body, PATCH_ALLOWED_FIELDS);
    const category = await loadCategory(id);
    if (!category) throw new ApiError('NOT_FOUND', 'Kategori bulunamadı.');
    const cityAuth = await requireSessionCityAccess(request, auth.session, category.cityId);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }
    const data: Record<string, unknown> = {};
    if (body.slug !== undefined) {
      const slug = requireBoundedString(body, 'slug', { max: 50 });
      if (!isValidSlugFormat(slug)) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz kategori tanımlayıcısı.', {
          details: { fields: [{ field: 'slug', reason: 'geçersiz slug biçimi' }] },
        });
      }
      if (slug !== category.slug) {
        const clash = await prisma.siteCategory.findUnique({
          where: { cityId_slug: { cityId: category.cityId, slug } },
          select: { id: true },
        });
        if (clash && clash.id !== category.id) {
          throw new ApiError('VALIDATION_ERROR', 'Bu slug bu şehirde zaten kullanımda.', { status: 409 });
        }
      }
      data.slug = slug;
    }
    if (body.name !== undefined) {
      const name = sanitizeTranslations(requireTranslations(body, 'name'));
      data.name = name as object;
    }
    if (body.icon !== undefined || body.customIconUrl !== undefined) {
      const rawIcon = optionalBoundedString(body, 'icon', { max: 30 });
      const customIconUrl = optionalBoundedString(body, 'customIconUrl', { max: 500 });
      if (customIconUrl !== undefined && customIconUrl !== null && !isAllowedCdnUrl(customIconUrl)) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: 'customIconUrl', reason: 'izin verilmeyen CDN URL' }] },
        });
      }
      const hasCustomIcon = customIconUrl !== undefined && customIconUrl !== null;
      const icon = (rawIcon === undefined || rawIcon === null || rawIcon === '')
        ? (hasCustomIcon ? 'site' : undefined) : rawIcon;
      if (icon !== undefined && !(CATEGORY_ICON_IDS as readonly string[]).includes(icon)) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: 'icon', reason: 'izin verilmeyen ikon değeri' }] },
        });
      }
      if (icon !== undefined) data.icon = icon;
      if (customIconUrl !== undefined) data.customIconUrl = customIconUrl;
    }
    if (body.customIconChecksum !== undefined) {
      const checksum = optionalBoundedString(body, 'customIconChecksum', { max: 64 });
      if (checksum !== undefined) data.customIconChecksum = checksum;
    }
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ id: category.id, unchanged: true });
    }
    const slugChanged =
      typeof data.slug === 'string' && data.slug !== category.slug;
    if (slugChanged) {
      await prisma.$transaction([
        prisma.siteCategory.update({ where: { id: category.id }, data }),
        prisma.site.updateMany({
          where: { cityId: category.cityId, category: category.slug },
          data: { category: data.slug as string },
        }),
      ]);
    } else {
      await prisma.siteCategory.update({ where: { id: category.id }, data });
    }
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId, action: AUDIT_ACTIONS.UPDATE, entityType: 'site_category',
      entityId: category.id, cityId: category.cityId,
      beforeData: { slug: category.slug, icon: category.icon },
      afterData: { changedFields: Object.keys(data) },
      ipAddress: requestContext.ipAddress, userAgent: requestContext.userAgent, requestId: requestContext.requestId, result: 'success',
    });
    if (!audit.ok) {
      if (slugChanged) {
        await prisma.$transaction([
          prisma.siteCategory.update({ where: { id: category.id }, data: { slug: category.slug, name: category.name, icon: category.icon, customIconUrl: category.customIconUrl, customIconChecksum: category.customIconChecksum } }),
          prisma.site.updateMany({ where: { cityId: category.cityId, category: data.slug as string }, data: { category: category.slug } }),
        ]).catch(() => undefined);
      } else {
        await prisma.siteCategory.update({ where: { id: category.id }, data: { slug: category.slug, name: category.name, icon: category.icon, customIconUrl: category.customIconUrl, customIconChecksum: category.customIconChecksum } }).catch(() => undefined);
      }
      throw new ApiError('INTERNAL_ERROR', 'Kategori güncellenemedi.');
    }
    return NextResponse.json({ id: category.id });
  },
);

export const DELETE = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['DELETE'] },
  async ({ request, params, requestContext }) => {
    const auth = await requireRole(request, CATEGORY_DELETE_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }
    const id = validateDbId(params.id, 'id');
    const category = await loadCategory(id);
    if (!category) throw new ApiError('NOT_FOUND', 'Kategori bulunamadı.');
    const cityAuth = await requireSessionCityAccess(request, auth.session, category.cityId);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }
    const siteUsingCategory = await prisma.site.findFirst({ where: { cityId: category.cityId, category: category.slug, deletedAt: null }, select: { id: true } });
    if (siteUsingCategory) {
      throw new ApiError('VALIDATION_ERROR', 'Bu kategori kullanımda olan bir eser tarafından referans alınıyor.', { status: 409 });
    }
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId, action: AUDIT_ACTIONS.DELETE, entityType: 'site_category',
      entityId: category.id, cityId: category.cityId,
      beforeData: { slug: category.slug, icon: category.icon },
      ipAddress: requestContext.ipAddress, userAgent: requestContext.userAgent, requestId: requestContext.requestId, result: 'success',
    });
    if (!audit.ok) throw new ApiError('INTERNAL_ERROR', 'Kategori silinemedi.');
    await prisma.siteCategory.delete({ where: { id: category.id } });
    return NextResponse.json({ id: category.id, deleted: true });
  },
);