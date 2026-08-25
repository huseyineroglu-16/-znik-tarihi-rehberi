import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { requireRole, requireRoleErrorResponse } from '@/lib/auth/requireRole';
import { ApiError } from '@/lib/api-security/safeError';
import { validateDbId } from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { SPONSOR_EVENT_NAMES } from '@/lib/api/analytics-events';
import { ANALYTICS_READ_ROLES } from '../../__shared__/roles';

/**
 * GET /api/admin/analytics/summary (spec §8.4, §5.4 "Analitik", §16.4).
 *
 * - ANALYTICS_READ_ROLES (SUPER_ADMIN/CONTENT_ADMIN/ANALYST) — read-only;
 *   GET olduğundan CSRF uygulanmaz, mutasyon YOKTUR.
 * - PII YOK: yanıt yalnızca toplam sayılar içerir — anonymousId DEĞERLERİ,
 *   IP, kullanıcı adı vb. ASLA dönmez (§16.4). uniqueVisitors yalnızca
 *   grup sayısıdır (pseudonymous küme kardinalitesi).
 * - City-scoped: SUPER_ADMIN tümü; diğerleri cityAccess kapsamı (§5.4
 *   "metrikler yalnız yetkili şehirler"). ?cityId= explicit filtresi
 *   erişim dışıysa 403.
 * - ?days= 1..90 (varsayılan 30) — bounded.
 */

const ALLOWED_QUERY_PARAMS = new Set(['cityId', 'days']);
const DEFAULT_DAYS = 30;
const MAX_DAYS = 90;

function queryError(field: string, reason: string): ApiError {
  return new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
    details: { fields: [{ field, reason }] },
  });
}

export const GET = withApiHandler(
  { rateLimit: 'adminMutation', methods: ['GET'] },
  async ({ request, searchParams }) => {
    for (const key of searchParams.keys()) {
      if (!ALLOWED_QUERY_PARAMS.has(key)) {
        throw queryError(key, 'bilinmeyen parametre');
      }
    }

    const auth = await requireRole(request, ANALYTICS_READ_ROLES);
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    // ---- days (bounded) ----
    let days = DEFAULT_DAYS;
    if (searchParams.has('days')) {
      const raw = searchParams.get('days');
      if (raw === null || !/^\d+$/.test(raw)) {
        throw queryError('days', 'tam sayı bekleniyor');
      }
      const parsed = Number.parseInt(raw, 10);
      if (parsed < 1 || parsed > MAX_DAYS) {
        throw queryError('days', `1..${MAX_DAYS} aralığında olmalı`);
      }
      days = parsed;
    }
    const since = new Date(Date.now() - days * 24 * 3_600_000);

    // ---- City scope ----
    let cityIdFilter: string | { in: string[] } | undefined;
    let cityScope: 'all' | string = 'all';
    if (auth.session.user.role !== 'SUPER_ADMIN') {
      const access = await prisma.adminUserCityAccess.findMany({
        where: { adminUserId: auth.session.adminUserId },
        select: { cityId: true },
      });
      const accessible = access.map((a) => a.cityId);
      if (searchParams.has('cityId')) {
        const explicit = validateDbId(searchParams.get('cityId'), 'cityId');
        if (!accessible.includes(explicit)) {
          const error = requireRoleErrorResponse({
            ok: false,
            status: 403,
            code: 'FORBIDDEN_CITY',
          });
          return NextResponse.json(error.body, { status: error.status });
        }
        cityIdFilter = explicit;
        cityScope = explicit;
      } else {
        cityIdFilter = { in: accessible };
        cityScope = 'accessible-cities';
      }
    } else if (searchParams.has('cityId')) {
      const explicit = validateDbId(searchParams.get('cityId'), 'cityId');
      cityIdFilter = explicit;
      cityScope = explicit;
    }

    const where: Prisma.AnalyticsEventWhereInput = {
      createdAt: { gte: since },
      ...(cityIdFilter !== undefined ? { cityId: cityIdFilter } : {}),
    };

    // ---- Toplam sayılar (PII'sız agregasyonlar) ----
    const [totalEvents, byEventGroups, visitorGroups] = await Promise.all([
      prisma.analyticsEvent.count({ where }),
      prisma.analyticsEvent.groupBy({
        by: ['eventName'],
        where,
        _count: { _all: true },
      }),
      prisma.analyticsEvent.groupBy({
        by: ['anonymousId'],
        where,
        _count: { _all: true },
      }),
    ]);

    const byEventName = byEventGroups
      .map((group) => ({ event: group.eventName, count: group._count._all }))
      .sort((a, b) => b.count - a.count);

    const sponsorSet = new Set<string>(SPONSOR_EVENT_NAMES);
    const sponsorEvents = byEventName.filter((entry) => sponsorSet.has(entry.event));

    return NextResponse.json({
      range: { days, since: since.toISOString() },
      cityScope,
      totals: {
        events: totalEvents,
        uniqueVisitors: visitorGroups.length, // küme kardinalitesi — değerler DÖNMEZ
      },
      byEventName,
      sponsor: {
        events: sponsorEvents.reduce((sum, entry) => sum + entry.count, 0),
        byEvent: sponsorEvents,
      },
    });
  },
);
