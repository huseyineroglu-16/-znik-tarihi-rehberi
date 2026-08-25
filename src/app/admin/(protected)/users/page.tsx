import { requireAdminPageSession } from '@/lib/admin-ui/server-data';
import { canViewUsers } from '@/lib/admin-ui/permissions';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { UsersPanel } from '@/components/admin/UsersPanel';

/**
 * /admin/users — Kullanıcılar & Roller (spec §5.1/§5.2).
 *
 * Yalnızca SUPER_ADMIN görür (UX). Rol değiştirme API'si backlog'da;
 * panel iskelettir, tüm mutasyon kontrolleri disabled.
 */
export default async function AdminUsersPage() {
  const session = await requireAdminPageSession();
  if (!canViewUsers(session.user.role)) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  return <UsersPanel />;
}
