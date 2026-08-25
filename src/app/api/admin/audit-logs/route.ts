import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { requireRole, requireRoleErrorResponse } from '@/lib/auth/requireRole';
import { isAuditAction } from '@/lib/audit/events';
import { ApiError } from '@/lib/api-security/safeError';
import {
  validateBoundedString,
  validateEnumValue,
  validatePagination,
  validateDbId,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { AUDIT_READ_ROLES } from '../__shared__/roles';

/**
 * GET /api/admin/audit-logs (spec §8.4 "Audit log — privileged role").
 *
 * - YALNIZCA SUPER_ADMIN (AUDIT_READ_ROLES) — read-only; CSRF uygulanmaz.
 * - Pagination (pageSize ≤ 100 — kanonik validatePagination) + whitelist
 *   filtreler: action (kanonik isAuditAction), result (success|failure),
 *   entityType (bounded string), entityId/actorId/cityId (UUID).
 * - Bilinmeyen query parametresi RED (§8.5).
 * - AuditLog APPEND-ONLY'dir; bu endpoint hiçbir yazma yapmaz.
 */

const ALLOWED_QUERY_PARAMS = new Set([
  'page',
  'pageSize',
  'action',
  'entityType',
  'entityId',
  'actorId',
  'cityId',
  'result',
]);

const AUDIT_RESULTS = ['success', 'failure'] as const;

const LOG_SELECT = {
  id: true,
  actorId: true,
  action: true,
  entityType: true,
  entityId: true,
  cityId: true,
  beforeData: true,
  afterData: true,
  ipAddress: true,
  userAgent: true,
  requestId: true,
  result: true,
  createdAt: true,
} as const;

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

    const auth = await requireRole(request, AUDIT_READ_ROLES);
    if (!auth.ok) {
      const error = requireRoleErrorResponse(auth);
      return NextResponse.json(error.body, { status: error.status });
    }

    const { page, pageSize } = validatePagination(searchParams);

    const where: Prisma.AuditLogWhereInput = {};
    if (searchParams.has('action')) {
      const action = searchParams.get('action');
      if (!isAuditAction(action)) {
        throw queryError('action', 'kanonik audit action bekleniyor');
      }
      where.action = action;
    }
    if (searchParams.has('result')) {
      where.result = validateEnumValue(searchParams.get('result'), 'result', AUDIT_RESULTS);
    }
    if (searchParams.has('entityType')) {
      where.entityType = validateBoundedString(
        searchParams.get('entityType'),
        'entityType',
        { max: 50, pattern: /^[a-z0-9_]+$/ },
      );
    }
    if (searchParams.has('entityId')) where.entityId = validateDbId(searchParams.get('entityId'), 'entityId');
    if (searchParams.has('actorId')) where.actorId = validateDbId(searchParams.get('actorId'), 'actorId');
    if (searchParams.has('cityId')) where.cityId = validateDbId(searchParams.get('cityId'), 'cityId');

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        select: LOG_SELECT,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.auditLog.count({ where }),
    ]);

    return NextResponse.json({
      logs,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  },
);
