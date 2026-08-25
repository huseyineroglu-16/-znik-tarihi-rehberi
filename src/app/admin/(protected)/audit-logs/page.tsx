import { requireAdminPageSession } from '@/lib/admin-ui/server-data';
import { canViewAuditLogs } from '@/lib/admin-ui/permissions';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { AuditLogViewer } from '@/components/admin/AuditLogViewer';

/**
 * /admin/audit-logs — Audit Log (spec §5.4).
 *
 * Salt-okunur; silme/düzenleme kontrolü YOKTUR (§5.4: "Audit log
 * değiştirilemez veya admin UI'dan silinemez"). Görünürlük UX'i
 * SUPER_ADMIN (navigation.ts); asıl erişim kontrolü API'de privileged
 * role şartıyla yapılır.
 */
export default async function AdminAuditLogsPage() {
  const session = await requireAdminPageSession();
  if (!canViewAuditLogs(session.user.role)) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  return <AuditLogViewer />;
}
