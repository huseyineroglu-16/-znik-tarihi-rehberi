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
import {
  rejectUnknownFields,
  validateDbId,
  validatePagination,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { MAX_RADIUS_METERS, SPONSORSHIP_PRIORITY_MAX } from '@/lib/sponsors/ranking';
import {
  optionalBoolean,
  optionalInt,
  optionalTranslations,
  requireIsoDate,
  requireTranslations,
  sanitizeTranslations,
} from '../../../__shared__/json-fields';
import { PLACE_READ_ROLES, PLACE_WRITE_ROLES } from '../../../__shared__/roles';

/**
 * POST /api/admin/places/{id}/sponsorships (spec §8.4, §5.4 "Mekanlar &
 * Sponsorluklar", §7.9, §12.10).
 *
 * Güvenlik:
 *  - PLACE_WRITE_ROLES + CSRF + cityAccess (mekanın şehri üzerinden).
 *  - Soft-delete edilmiş mekana sponsorluk EKLENEMEZ → 404 (§7.8 deletedAt).
 *  - endDate > startDate; radiusMeters pozitif + bounded (≤5000 — ranking
 *    üst sınırıyla aynı); priority bounded int (0..10); label ZORUNLU ve
 *    boş olamaz (kanonik translations doğrulaması boş değeri RED eder).
 *  - Aktif sponsorluk tarih ÇAKIŞMASI reddedilir (§5.4 "Sponsorluk
 *    çakışmaları kontrol edilir") — ranking tek eligible sponsorluk seçer.
 *  - Her değişiklik sponsorship_change audit'i (§12.10/§17.1).
 */

const ALLOWED_FIELDS = [
  'campaign',
  'active',
  'startDate',
  'endDate',
  'priority',
  'radiusMeters',
  'label',
] as const;

export const GET = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['GET'] },
  async ({ request, params, searchParams }) => {
    const auth = await requireRole(request, PLACE_READ_ROLES);
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const placeId = validateDbId(params.id, 'id');
    const pagination = validatePagination(searchParams);

    const place = await prisma.place.findUnique({
      where: { id: placeId },
      select: { id: true, cityId: true, deletedAt: true },
    });
    if (!place || place.deletedAt !== null) {
      throw new ApiError('NOT_FOUND', 'Mekan bulunamadı.');
    }

    const cityAuth = await requireSessionCityAccess(request, auth.session, place.cityId);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const where = { placeId: place.id };
    const [items, total] = await Promise.all([
      prisma.sponsorship.findMany({
        where,
        orderBy: [{ active: 'desc' }, { startDate: 'desc' }],
        skip: (pagination.page - 1) * pagination.pageSize,
        take: pagination.pageSize,
        select: {
          id: true,
          placeId: true,
          campaign: true,
          active: true,
          startDate: true,
          endDate: true,
          priority: true,
          radiusMeters: true,
          label: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.sponsorship.count({ where }),
    ]);

    return NextResponse.json({
      items,
      pagination: {
        page: pagination.page,
        pageSize: pagination.pageSize,
        total,
        totalPages: Math.ceil(total / pagination.pageSize),
      },
    });
  },
);

export const POST = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['POST'] },
  async ({ request, params, body, requestContext }) => {
    const auth = await requireRole(request, PLACE_WRITE_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const placeId = validateDbId(params.id, 'id');
    if (!body) throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    rejectUnknownFields(body, ALLOWED_FIELDS);

    // ---- Mekan yükleme (cityAccess mekanın şehri üzerinden) ----
    const place = await prisma.place.findUnique({
      where: { id: placeId },
      select: { id: true, cityId: true, slug: true, deletedAt: true },
    });
    if (!place || place.deletedAt !== null) {
      throw new ApiError('NOT_FOUND', 'Mekan bulunamadı.');
    }

    const cityAuth = await requireSessionCityAccess(request, auth.session, place.cityId);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- Alan doğrulama ----
    const label = sanitizeTranslations(requireTranslations(body, 'label'));
    const campaign = optionalTranslations(body, 'campaign');
    const active = optionalBoolean(body, 'active') ?? true;
    const startDate = requireIsoDate(body, 'startDate');
    const endDate = requireIsoDate(body, 'endDate');
    if (endDate.getTime() <= startDate.getTime()) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz sponsorluk tarihleri.', {
        details: { fields: [{ field: 'endDate', reason: 'endDate startDate sonrası olmalı' }] },
      });
    }
    const priority = optionalInt(body, 'priority', {
      min: 0,
      max: SPONSORSHIP_PRIORITY_MAX,
    }) ?? 0;
    const radiusMeters = optionalInt(body, 'radiusMeters', {
      min: 1,
      max: MAX_RADIUS_METERS,
    }) ?? 800;

    // ---- Aktif sponsorluk çakışma kontrolü (§5.4 — yalnız aktif sponsorluklar için) ----
    if (active) {
      const overlapping = await prisma.sponsorship.findFirst({
        where: {
          placeId: place.id,
          active: true,
          startDate: { lte: endDate },
          endDate: { gte: startDate },
        },
        select: { id: true },
      });
      if (overlapping) {
        throw new ApiError(
          'VALIDATION_ERROR',
          'Bu mekanda tarih aralığı çakışan aktif sponsorluk var.',
          { status: 409 },
        );
      }
    }

    // ---- Kayıt ----
    const created = await prisma.sponsorship.create({
      data: {
        placeId: place.id,
        ...(campaign !== undefined && campaign !== null
          ? { campaign: campaign as object }
          : {}),
        active,
        startDate,
        endDate,
        priority,
        radiusMeters,
        label: label as object,
        createdBy: auth.session.adminUserId,
        updatedBy: auth.session.adminUserId,
      },
      select: { id: true },
    });

    // ---- sponsorship_change audit (fail-closed; §12.10) ----
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: AUDIT_ACTIONS.SPONSORSHIP_CHANGE,
      entityType: 'sponsorship',
      entityId: created.id,
      cityId: place.cityId,
      afterData: {
        placeId: place.id,
        placeSlug: place.slug,
        mode: 'create',
        active,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        priority,
        radiusMeters,
      },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      await prisma.sponsorship.delete({ where: { id: created.id } }).catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Sponsorluk oluşturulamadı.');
    }

    return NextResponse.json({ id: created.id }, { status: 201 });
  },
);
