import { NextResponse } from 'next/server';
import { requireRole, requireRoleErrorResponse } from '@/lib/auth/requireRole';
import { ADMIN_SESSION_COOKIE, validateSession } from '@/lib/auth/session';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
import { AUDIT_ACTIONS } from '@/lib/audit/events';
import { ApiError } from '@/lib/api-security/safeError';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { validateUpload } from '@/lib/upload/validate';
import { getUploadStorage } from '@/lib/upload/storage';
import { requireFormFile } from '@/lib/upload/http';
import { CATEGORY_WRITE_ROLES } from '../__shared__/roles';
import { sha256Hex } from '@/lib/upload/checksum';

export const POST = withApiHandler(
  {
    rateLimit: 'adminUpload',
    methods: ['POST'],
    bodyMode: 'multipart',
    maxBodyBytes: 640 * 1024,
    preBodyGuard: async (request) => {
      const auth = await requireRole(request, CATEGORY_WRITE_ROLES, { mutation: true });
      if (!auth.ok) {
        const error = requireRoleErrorResponse(auth);
        return NextResponse.json(error.body, { status: error.status });
      }
    },
  },
  async ({ request, form, requestContext }) => {
    if (!form) throw new ApiError('BAD_REQUEST', 'Geçersiz istek gövdesi.');
    const file = requireFormFile(form, 'file');
    const buffer = new Uint8Array(await file.arrayBuffer());
    const validated = await validateUpload({ kind: 'marker_icon', data: buffer, originalFilename: file.name });
    const storage = getUploadStorage();
    const stored = await storage.putQuarantine(buffer, { contentType: validated.mime, extension: validated.extension });
    const promoted = await storage.promoteToPublic(stored.key, { contentType: validated.mime });
    const cookieToken = request.cookies?.get(ADMIN_SESSION_COOKIE)?.value;
    const session = cookieToken ? await validateSession(cookieToken) : undefined;
    const actorId = session?.ok ? session.session.adminUserId : 'unknown';
    const audit = await writeAuditLog({
      actorId, action: AUDIT_ACTIONS.FILE_UPLOAD, entityType: 'category_icon', entityId: promoted.key,
      afterData: { kind: 'marker_icon', sizeBytes: buffer.length, mime: validated.mime, width: validated.width, height: validated.height },
      ipAddress: requestContext.ipAddress, userAgent: requestContext.userAgent, requestId: requestContext.requestId, result: 'success',
    });
    if (!audit.ok) {
      await storage.deletePublic(promoted.key).catch(() => undefined);
      throw new ApiError('INTERNAL_ERROR', 'Yükleme tamamlanamadı.');
    }
    const checksum = await sha256Hex(buffer.buffer);
    return NextResponse.json({ iconUrl: promoted.url, iconChecksum: checksum }, { status: 201 });
  },
);