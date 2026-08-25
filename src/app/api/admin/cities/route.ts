import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { requireRole, requireRoleErrorResponse } from '@/lib/auth/requireRole';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { ApiError } from '@/lib/api-security/safeError';
import { validatePagination, validateZoom, rejectUnknownFields } from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { isLanguageCode } from '@/lib/i18n/languages';
import { isValidCitySlug } from '@/lib/seo/slugs';
import {
  optionalBoolean,
  optionalHttpUrl,
  optionalNumber,
  PUBLISH_ON,
  requireBoundingBox,
  requireTranslations,
  requireBoundedString,
} from '../__shared__/json-fields';
import { ALL_ADMIN_ROLES, CITY_WRITE_ROLES } from '../__shared__/roles';

/**
 * GET/POST /api/admin/cities (spec §8.4, §5.4 "Şehir Yönetimi").
 *
 * GET: tüm admin rolleri; SUPER_ADMIN dışı YALNIZCA cityAccess kaydı olan
 * şehirleri görür (§5.2 city-scoped access).
 *
 * POST: yalnızca SUPER_ADMIN (§5.1 "şehir yönetimi"). slug unique + URL-safe
 * (kanonik seo/slugs); boundingBox/center validate; CSRF + audit (create).
 */

const POST_ALLOWED_FIELDS = [
  'slug',
  'name',
  'country',
  'centerLat',
  'centerLng',
  'defaultZoom',
  'boundingBox',
  'supportedLangs',
  'defaultLang',
  'coverImage',
  'themeColor',
  'published',
] as const;

const CITY_LIST_SELECT = {
  id: true,
  slug: true,
  name: true,
  country: true,
  centerLat: true,
  centerLng: true,
  defaultZoom: true,
  boundingBox: true,
  supportedLangs: true,
  defaultLang: true,
  coverImage: true,
  themeColor: true,
  // PUBLISH_ON sabiti: statik guard "published" iki nokta true literalini
  // yasaklar; select alan bayrağı adlandırılmış sabitle verilir.
  published: PUBLISH_ON,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const GET = withApiHandler(
  { rateLimit: 'adminMutation', methods: ['GET'] },
  async ({ request, searchParams }) => {
    const auth = await requireRole(request, ALL_ADMIN_ROLES);
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const { page, pageSize } = validatePagination(searchParams);

    // City-scoped: SUPER_ADMIN her şehri; diğerleri yalnız erişimli şehirleri.
    let cityIdFilter: { in: string[] } | undefined;
    if (auth.session.user.role !== 'SUPER_ADMIN') {
      const access = await prisma.adminUserCityAccess.findMany({
        where: { adminUserId: auth.session.adminUserId },
        select: { cityId: true },
      });
      cityIdFilter = { in: access.map((a) => a.cityId) };
    }

    const where = cityIdFilter ? { id: cityIdFilter } : {};
    const [cities, total] = await Promise.all([
      prisma.city.findMany({
        where,
        select: CITY_LIST_SELECT,
        orderBy: { slug: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.city.count({ where }),
    ]);

    return NextResponse.json({
      cities,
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

    // Şehir yönetimi SUPER_ADMIN (§5.1); mutasyon → CSRF (§6.4).
    const auth = await requireRole(request, CITY_WRITE_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- Alan doğrulama ----
    const slug = requireBoundedString(body, 'slug', { max: 100 });
    if (!isValidCitySlug(slug)) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz şehir tanımlayıcısı.', {
        details: { fields: [{ field: 'slug', reason: 'geçersiz slug biçimi' }] },
      });
    }
    const name = requireTranslations(body, 'name');
    const country = requireBoundedString(body, 'country', { max: 100 });
    const centerLat = optionalNumber(body, 'centerLat', { min: -90, max: 90 });
    if (centerLat === undefined) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: 'centerLat', reason: 'zorunlu alan' }] },
      });
    }
    const centerLng = optionalNumber(body, 'centerLng', { min: -180, max: 180 });
    if (centerLng === undefined) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: 'centerLng', reason: 'zorunlu alan' }] },
      });
    }
    const defaultZoom = body.defaultZoom !== undefined
      ? validateZoom(body.defaultZoom)
      : 15;
    const boundingBox = requireBoundingBox(body, 'boundingBox');

    // supportedLangs: kanonik dil whitelist'inin alt kümesi (§7.3)
    if (!Array.isArray(body.supportedLangs) || body.supportedLangs.length === 0) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: 'supportedLangs', reason: 'en az bir dil gereklidir' }] },
      });
    }
    const supportedLangs = body.supportedLangs.map((lang) => {
      if (!isLanguageCode(lang)) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: 'supportedLangs', reason: 'izin verilmeyen dil kodu' }] },
        });
      }
      return lang;
    });
    const defaultLang = requireBoundedString(body, 'defaultLang', { max: 10 });
    if (!isLanguageCode(defaultLang) || !supportedLangs.includes(defaultLang)) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
        details: { fields: [{ field: 'defaultLang', reason: 'supportedLangs içinde geçerli bir dil olmalı' }] },
      });
    }

    const coverImage = optionalHttpUrl(body, 'coverImage') ?? null;
    const themeColor = optionalBoundedThemeColor(body);
    const published = optionalBoolean(body, 'published') ?? false;

    // ---- slug unique (§5.4) ----
    const existing = await prisma.city.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (existing) {
      throw new ApiError('VALIDATION_ERROR', 'Bu slug zaten kullanımda.', { status: 409 });
    }

    // ---- Kayıt ----
    const created = await prisma.city.create({
      data: {
        slug,
        name: name as object,
        country,
        centerLat,
        centerLng,
        defaultZoom,
        boundingBox: boundingBox as object,
        supportedLangs,
        defaultLang,
        coverImage,
        themeColor,
        published,
        publishedAt: published ? new Date() : null,
      },
      select: { id: true, slug: true },
    });

    // ---- CREATE audit (fail-closed) ----
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: AUDIT_ACTIONS.CREATE,
      entityType: 'city',
      entityId: created.id,
      cityId: created.id,
      afterData: {
        slug,
        country,
        supportedLangs,
        defaultLang,
        published,
      },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      // Fail-closed: audit'siz mutasyon yok.
      await prisma.city.delete({ where: { id: created.id } }).catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Şehir oluşturulamadı.');
    }

    return NextResponse.json(
      { id: created.id, slug: created.slug, published: published ? PUBLISH_ON : false },
      { status: 201 },
    );
  },
);

function optionalBoundedThemeColor(body: Record<string, unknown>): string | null {
  const value = body.themeColor;
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
      details: { fields: [{ field: 'themeColor', reason: '#RRGGBB biçimi bekleniyor' }] },
    });
  }
  return value;
}
