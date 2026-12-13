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
import { MAX_RADIUS_METERS, SPONSORSHIP_PRIORITY_MAX } from '@/lib/sponsors/ranking';
import {
  optionalBoolean,
  optionalInt,
  optionalIsoDate,
  optionalTranslations,
  requireTranslations,
  sanitizeTranslations,
} from '../../__shared__/json-fields';
import { PLACE_WRITE_ROLES } from '../../__shared__/roles';

/**
 * PATCH /api/admin/sponsorships/{id} (spec §8.4, §5.4, §7.9, §12.10).
 *
 * Kısmi güncelleme: verilmeyen alan DOKUNULMAZ. Soft-delete edilmiş mekana
 * ait sponsorluk güncellenemez → 404 (§7.8 deletedAt). Birleşik tarih aralığı
 * (body ∪ mevcut) endDate > startDate zorunlu; çakışan AKTİF sponsorluk
 * reddedilir (kendi hariç). Her değişiklik sponsorship_change audit'i
 * (before/after özeti — §12.10 "sponsorluk geçmişi audit log'da tutulur").
 */

const PATCH_ALLOWED_FIELDS = [
  'campaign',
  'active',
  'startDate',
  'endDate',
  'priority',
  'radiusMeters',
  'label',
] as const;

interface SponsorshipRecord {
  id: string;
  placeId: string;
  campaign: Prisma.JsonValue | null;
  active: boolean;
  startDate: Date;
  endDate: Date;
  priority: number;
  radiusMeters: number;
  label: Prisma.JsonValue;
}

async function loadSponsorship(id: string): Promise<
  (SponsorshipRecord & { cityId: string; placeSlug: string }) | null
> {
  const record = await prisma.sponsorship.findUnique({
    where: { id },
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
      place: { select: { cityId: true, slug: true, deletedAt: true } },
    },
  });
  if (!record) return null;
  // F-1: soft-delete edilmiş mekana ait sponsorluk güncellenemez (§7.8) —
  // route'un NOT_FOUND kontrolüne null döner (varlık sızdırmaz 404).
  if (record.place.deletedAt !== null) return null;
  const { place, ...sponsorship } = record;
  return { ...sponsorship, cityId: place.cityId, placeSlug: place.slug };
}

export const PATCH = withApiHandler<{ id: string }>(
  { rateLimit: 'adminMutation', methods: ['PATCH'] },
  async ({ request, params, body, requestContext }) => {
    const auth = await requireRole(request, PLACE_WRITE_ROLES, { mutation: true });
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const id = validateDbId(params.id, 'id');
    if (!body) throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    rejectUnknownFields(body, PATCH_ALLOWED_FIELDS);

    const sponsorship = await loadSponsorship(id);
    if (!sponsorship) throw new ApiError('NOT_FOUND', 'Sponsorluk bulunamadı.');

    const cityAuth = await requireSessionCityAccess(request, auth.session, sponsorship.cityId);
    if (!cityAuth.ok) {
      const error = requireRoleErrorResponse(cityAuth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- Alan doğrulama (kısmi; birleşik tarih kontrolü ile) ----
    const data: Record<string, unknown> = {};

    if (body.label !== undefined) {
      data.label = sanitizeTranslations(requireTranslations(body, 'label'));
    }
    if (body.campaign !== undefined) {
      // PATCH semantiği: null → Prisma.DbNull ile temizle; değer → kanonik doğrula+sanitize.
      const campaign = optionalTranslations(body, 'campaign');
      data.campaign = campaign === null ? Prisma.DbNull : campaign;
    }
    const active = optionalBoolean(body, 'active');
    if (active !== undefined) data.active = active;

    const startDate = optionalIsoDate(body, 'startDate') ?? sponsorship.startDate;
    const endDate = optionalIsoDate(body, 'endDate') ?? sponsorship.endDate;
    if (endDate.getTime() <= startDate.getTime()) {
      throw new ApiError('VALIDATION_ERROR', 'Geçersiz sponsorluk tarihleri.', {
        details: { fields: [{ field: 'endDate', reason: 'endDate startDate sonrası olmalı' }] },
      });
    }
    if (body.startDate !== undefined) data.startDate = startDate;
    if (body.endDate !== undefined) data.endDate = endDate;

    const priority = optionalInt(body, 'priority', {
      min: 0,
      max: SPONSORSHIP_PRIORITY_MAX,
    });
    if (priority !== undefined) data.priority = priority;

    const radiusMeters = optionalInt(body, 'radiusMeters', {
      min: 1,
      max: MAX_RADIUS_METERS,
    });
    if (radiusMeters !== undefined) data.radiusMeters = radiusMeters;

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ id: sponsorship.id, unchanged: true });
    }

    // ---- Aktif sponsorluk çakışması (kendi hariç; §5.4) ----
    const nextActive = (data.active as boolean | undefined) ?? sponsorship.active;
    if (nextActive) {
      const overlapping = await prisma.sponsorship.findFirst({
        where: {
          placeId: sponsorship.placeId,
          active: true,
          id: { not: sponsorship.id },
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

    // ---- Güncelleme ----
    await prisma.sponsorship.update({
      where: { id: sponsorship.id },
      data: { ...data, updatedBy: auth.session.adminUserId },
    });

    // ---- sponsorship_change audit (fail-closed) ----
    const audit = await writeAuditLog({
      actorId: auth.session.adminUserId,
      action: AUDIT_ACTIONS.SPONSORSHIP_CHANGE,
      entityType: 'sponsorship',
      entityId: sponsorship.id,
      cityId: sponsorship.cityId,
      beforeData: {
        placeId: sponsorship.placeId,
        placeSlug: sponsorship.placeSlug,
        active: sponsorship.active,
        startDate: sponsorship.startDate.toISOString(),
        endDate: sponsorship.endDate.toISOString(),
        priority: sponsorship.priority,
        radiusMeters: sponsorship.radiusMeters,
      },
      afterData: {
        placeId: sponsorship.placeId,
        placeSlug: sponsorship.placeSlug,
        mode: 'update',
        changedFields: Object.keys(data),
        active: nextActive,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        priority: priority ?? sponsorship.priority,
        radiusMeters: radiusMeters ?? sponsorship.radiusMeters,
      },
      ipAddress: requestContext.ipAddress,
      userAgent: requestContext.userAgent,
      requestId: requestContext.requestId,
      result: 'success',
    });
    if (!audit.ok) {
      // Fail-closed: önceki değerlere dönüş.
      await prisma.sponsorship
        .update({
          where: { id: sponsorship.id },
          data: {
            campaign: sponsorship.campaign === null ? Prisma.JsonNull : sponsorship.campaign,
            active: sponsorship.active,
            startDate: sponsorship.startDate,
            endDate: sponsorship.endDate,
            priority: sponsorship.priority,
            radiusMeters: sponsorship.radiusMeters,
            label: sponsorship.label === null ? Prisma.JsonNull : sponsorship.label,
            updatedBy: auth.session.adminUserId,
          },
        })
        .catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Sponsorluk güncellenemedi.');
    }

    return NextResponse.json({ id: sponsorship.id });
  },
);
