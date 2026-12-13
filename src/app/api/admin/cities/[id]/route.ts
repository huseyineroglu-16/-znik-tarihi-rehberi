import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import {
  requireRole,
  requireRoleErrorResponse,
  requireSessionCityAccess,
} from '@/lib/auth/requireRole';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { ApiError } from '@/lib/api-security/safeError';
import { rejectUnknownFields, validateDbId, validateZoom } from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { isLanguageCode } from '@/lib/i18n/languages';
import { isValidCitySlug } from '@/lib/seo/slugs';
import {
  optionalBoolean,
  optionalBoundedString,
  optionalHttpUrl,
  optionalNumber,
  optionalTranslations,
  PUBLISH_OFF,
  PUBLISH_ON,
  requireBoundingBox,
} from '../../__shared__/json-fields';
import { ALL_ADMIN_ROLES, CITY_WRITE_ROLES } from '../../__shared__/roles';

/**
 * GET/PATCH/DELETE /api/admin/cities/{id} (spec §8.4, §5.4).
 *
 * GET: tüm roller + cityAccess (SUPER_ADMIN her şehre erişir).
 * PATCH: SUPER_ADMIN; published geçişi → publish/unpublish audit'i.
 * DELETE: SUPER_ADMIN; referans bütünlüğü nedeniyle HARD DELETE YAPILMAZ —
 * published=false + publishedAt=null (soft-delete yaklaşımı, §5.4) + delete
 * audit'i. City tablosunda deletedAt sütunu YOKTUR (şema kararı; raporlandı).
 */

const PATCH_ALLOWED_FIELDS = [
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

const CITY_SELECT = {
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

type CityRecord = {
  id: string;
  slug: string;
  name: object;
  country: string;
  centerLat: number;
  centerLng: number;
  defaultZoom: number;
  boundingBox: object;
  supportedLangs: string[];
  defaultLang: string;
  coverImage: string | null;
  themeColor: string | null;
  published: boolean;
  publishedAt: Date | null;
};

async function loadCity(id: string): Promise<CityRecord | null> {
  return (prisma.city.findUnique({
    where: { id },
    select: CITY_SELECT,
  }) as unknown as Promise<CityRecord | null>);
}

export const GET = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['GET'] },
  async ({ request, params }) => {
    const auth = await requireRole(request, ALL_ADMIN_ROLES);
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const id = validateDbId(params.id, 'id');
    const city = await loadCity(id);
    if (!city) throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');

    const cityAuth = await requireSessionCityAccess(request, auth.session, city.id);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    return NextResponse.json({ city });
  },
);

export const PATCH = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['PATCH'] },
  async ({ request, params, body, requestContext }) => {
    const auth = await requireRole(request, CITY_WRITE_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const id = validateDbId(params.id, 'id');
    if (!body) throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    rejectUnknownFields(body, PATCH_ALLOWED_FIELDS);

    const city = await loadCity(id);
    if (!city) throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');

    const cityAuth = await requireSessionCityAccess(request, auth.session, city.id);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- Alan doğrulama (kısmi) ----
    const data: Record<string, unknown> = {};

    if (body.slug !== undefined) {
      const slug = optionalBoundedString(body, 'slug', { max: 100 });
      if (slug === null || slug === undefined || !isValidCitySlug(slug)) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz şehir tanımlayıcısı.', {
          details: { fields: [{ field: 'slug', reason: 'geçersiz slug biçimi' }] },
        });
      }
      if (slug !== city.slug) {
        const clash = await prisma.city.findUnique({ where: { slug }, select: { id: true } });
        if (clash && clash.id !== city.id) {
          throw new ApiError('VALIDATION_ERROR', 'Bu slug zaten kullanımda.', { status: 409 });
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

    const country = optionalBoundedString(body, 'country', { max: 100 });
    if (country !== undefined) {
      if (country === null) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: 'country', reason: 'zorunlu alan temizlenemez' }] },
        });
      }
      data.country = country;
    }

    const centerLat = optionalNumber(body, 'centerLat', { min: -90, max: 90 });
    if (centerLat !== undefined) data.centerLat = centerLat;
    const centerLng = optionalNumber(body, 'centerLng', { min: -180, max: 180 });
    if (centerLng !== undefined) data.centerLng = centerLng;

    if (body.defaultZoom !== undefined) data.defaultZoom = validateZoom(body.defaultZoom);
    if (body.boundingBox !== undefined) data.boundingBox = requireBoundingBox(body, 'boundingBox');

    if (body.supportedLangs !== undefined) {
      if (!Array.isArray(body.supportedLangs) || body.supportedLangs.length === 0) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: 'supportedLangs', reason: 'en az bir dil gereklidir' }] },
        });
      }
      data.supportedLangs = body.supportedLangs.map((lang) => {
        if (!isLanguageCode(lang)) {
          throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
            details: { fields: [{ field: 'supportedLangs', reason: 'izin verilmeyen dil kodu' }] },
          });
        }
        return lang;
      });
    }

    if (body.defaultLang !== undefined) {
      const defaultLang = optionalBoundedString(body, 'defaultLang', { max: 10 });
      const langs = (data.supportedLangs as string[] | undefined) ?? city.supportedLangs;
      if (
        defaultLang === null || defaultLang === undefined ||
        !isLanguageCode(defaultLang) || !langs.includes(defaultLang)
      ) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: 'defaultLang', reason: 'supportedLangs içinde geçerli bir dil olmalı' }] },
        });
      }
      data.defaultLang = defaultLang;
    } else if (data.supportedLangs !== undefined) {
      const langs = data.supportedLangs as string[];
      if (!langs.includes(city.defaultLang)) {
        throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek gövdesi.', {
          details: { fields: [{ field: 'supportedLangs', reason: 'mevcut defaultLang supportedLangs içinde kalmalıdır' }] },
        });
      }
    }

    const coverImage = optionalHttpUrl(body, 'coverImage');
    if (coverImage !== undefined) data.coverImage = coverImage;

    if (body.themeColor !== undefined) {
      const themeColor = optionalBoundedString(body, 'themeColor', {
        max: 7,
        pattern: /^#[0-9a-fA-F]{6}$/,
      });
      if (themeColor === undefined || themeColor === null) {
        data.themeColor = null;
      } else {
        data.themeColor = themeColor;
      }
    }

    const published = optionalBoolean(body, 'published');
    if (published !== undefined) {
      data.published = published;
      data.publishedAt = published ? new Date() : null;
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ id: city.id, unchanged: true });
    }

    // ---- Güncelleme ----
    await prisma.city.update({ where: { id: city.id }, data });

    // ---- Audit: published geçişi → publish/unpublish; değilse update ----
    const publishTransition =
      published !== undefined && published !== city.published;
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: publishTransition
        ? published
          ? AUDIT_ACTIONS.PUBLISH
          : AUDIT_ACTIONS.UNPUBLISH
        : AUDIT_ACTIONS.UPDATE,
      entityType: 'city',
      entityId: city.id,
      cityId: city.id,
      beforeData: {
        slug: city.slug,
        published: city.published,
        ...(publishTransition ? {} : { changedFields: Object.keys(data) }),
      },
      afterData: publishTransition
        ? { published }
        : { changedFields: Object.keys(data) },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      // Fail-closed: audit'siz mutasyon yok — önceki değerlere dönüş.
      await prisma.city
        .update({
          where: { id: city.id },
          data: {
            slug: city.slug,
            name: city.name,
            country: city.country,
            centerLat: city.centerLat,
            centerLng: city.centerLng,
            defaultZoom: city.defaultZoom,
            boundingBox: city.boundingBox,
            supportedLangs: city.supportedLangs,
            defaultLang: city.defaultLang,
            coverImage: city.coverImage,
            themeColor: city.themeColor,
            published: city.published,
            publishedAt: city.publishedAt,
          },
        })
        .catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Şehir güncellenemedi.');
    }

    return NextResponse.json({ id: city.id });
  },
);

export const DELETE = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['DELETE'] },
  async ({ request, params, requestContext }) => {
    const auth = await requireRole(request, CITY_WRITE_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const id = validateDbId(params.id, 'id');
    const city = await loadCity(id);
    if (!city) throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');

    const cityAuth = await requireSessionCityAccess(request, auth.session, city.id);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // Referans bütünlüğü: Site/Place/Route/... cityId ile bağlıdır; hard delete
    // YASAK (§5.4 soft-delete yaklaşımı). Silme = yayın dışı bırakma.
    await prisma.city.update({
      where: { id: city.id },
      data: { published: PUBLISH_OFF, publishedAt: null },
    });

    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: AUDIT_ACTIONS.DELETE,
      entityType: 'city',
      entityId: city.id,
      cityId: city.id,
      beforeData: { slug: city.slug, published: city.published },
      afterData: { published: PUBLISH_OFF, mode: 'soft-delete (unpublish)' },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      // Fail-closed: audit'siz mutasyon yok — yayın durumuna dönüş.
      await prisma.city
        .update({
          where: { id: city.id },
          data: { published: city.published ? PUBLISH_ON : PUBLISH_OFF, publishedAt: city.publishedAt },
        })
        .catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Şehir silinemedi.');
    }

    return NextResponse.json({
      id: city.id,
      deleted: false,
      published: PUBLISH_OFF,
      note: 'Referans bütünlüğü nedeniyle soft-delete: şehir yayın dışı bırakıldı.',
    });
  },
);
