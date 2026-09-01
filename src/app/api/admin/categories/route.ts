import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { requireRole, requireRoleErrorResponse } from '@/lib/auth/requireRole';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { ApiError } from '@/lib/api-security/safeError';
import { rejectUnknownFields, validatePagination, validateDbId } from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { isValidSlugFormat } from '@/lib/seo/slugs';
import { isAllowedCdnUrl } from '@/lib/seo/cdn-assets';
import { CATEGORY_ICON_IDS } from '@/lib/providers/category-icons';
import { cityScopeWhere, resolveCityScope } from '../__shared__/city-scope';
import { requireBoundedString, requireTranslations, sanitizeTranslations, optionalBoundedString } from '../__shared__/json-fields';
import { CATEGORY_READ_ROLES, CATEGORY_WRITE_ROLES } from '../__shared__/roles';

const POST_ALLOWED_FIELDS = ['cityId', 'slug', 'name', 'icon', 'customIconUrl', 'customIconChecksum'] as const;

const CATEGORY_LIST_SELECT = {
  id: true, cityId: true, slug: true, name: true, icon: true,
  customIconUrl: true, createdAt: true, updatedAt: true,
} as const;

export const GET = withApiHandler(
  { rateLimit: 'adminMutation', methods: ['GET'] },
  async ({ request, searchParams }) => {
    const auth = await requireRole(request, CATEGORY_READ_ROLES);
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }
    const { page, pageSize } = validatePagination(searchParams);
    const explicitCityId = searchParams.has('cityId')
      ? validateDbId(searchParams.get('cityId'), 'cityId') : undefined;
    const scope = await resolveCityScope(auth.session.adminUserId, auth.session.user.role);
    const scoped = cityScopeWhere(scope, explicitCityId);
    if (scoped.forbidden) {
      const error = requireRoleErrorResponse({ ok: false, status: 403, code: 'FORBIDDEN_CITY' });
      return NextResponse.json(error.body, { status: error.status });
    }
    const where = scoped.where;
    const [categories, total] = await Promise.all([
      prisma.siteCategory.findMany({ where, select: CATEGORY_LIST_SELECT, orderBy: { slug: 'asc' }, skip: (page - 1) * pageSize, take: pageSize }),
      prisma.siteCategory.count({ where }),
    ]);
    return NextResponse.json({ categories, pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } });
  },
);

export const POST = withApiHandler(
  { rateLimit: 'adminMutation', methods: ['POST'] },
  async ({ request, body, requestContext }) => {
    if (!body) throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    rejectUnknownFields(body, POST_ALLOWED_FIELDS);
    const auth = await requireRole(request, CATEGORY_WRITE_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }
    const cityId = validateDbId(body.cityId, 'cityId');
    const slug = requireBoundedString(body, 'slug', { max: 50 });
    if (!isValidSlugFormat(slug)) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz kategori tanımlayıcısı.', {
        details: { fields: [{ field: 'slug', reason: 'geçersiz slug biçimi' }] },
      });
    }
    const name = sanitizeTranslations(requireTranslations(body, 'name'));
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
    if (!icon || !(CATEGORY_ICON_IDS as readonly string[]).includes(icon)) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: 'icon', reason: 'izin verilmeyen ikon değeri' }] },
      });
    }
    const customIconChecksum = optionalBoundedString(body, 'customIconChecksum', { max: 64 });
    const city = await prisma.city.findUnique({ where: { id: cityId }, select: { id: true, slug: true } });
    if (!city) throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    const cityAuth = await requireRole(request, CATEGORY_WRITE_ROLES, { mutation: true, cityId: city.id });
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }
    const clash = await prisma.siteCategory.findUnique({ where: { cityId_slug: { cityId: city.id, slug } }, select: { id: true } });
    if (clash) throw new ApiError('VALIDATION_ERROR', 'Bu slug bu şehirde zaten kullanımda.', { status: 409 });
    const created = await prisma.siteCategory.create({
      data: { cityId: city.id, slug, name: name as object, icon, ...(customIconUrl !== undefined ? { customIconUrl } : {}), ...(customIconChecksum !== undefined ? { customIconChecksum } : {}) },
      select: { id: true, slug: true },
    });
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId, action: AUDIT_ACTIONS.CREATE, entityType: 'site_category',
      entityId: created.id, cityId: city.id, afterData: { slug, icon },
      ipAddress: requestContext.ipAddress, userAgent: requestContext.userAgent, requestId: requestContext.requestId, result: 'success',
    });
    if (!audit.ok) {
      await prisma.siteCategory.delete({ where: { id: created.id } }).catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Kategori oluşturulamadı.');
    }
    return NextResponse.json({ id: created.id, slug: created.slug }, { status: 201 });
  },
);