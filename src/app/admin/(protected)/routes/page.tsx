import { requireAdminPageSession, getAuthorizedCities } from '@/lib/admin-ui/server-data';
import { canAccessNavItem } from '@/lib/admin-ui/navigation';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { RoutesManager } from '@/components/admin/RoutesManager';

/**
 * /admin/routes — Rota Yönetimi (spec §5.3, §5.4 "Rota Yönetimi", §8.4).
 *
 * Rol kapısı canAccessNavItem UX'tir; bağlayıcı yetki API tarafında
 * requireRole ile (ROUTE_READ/WRITE/DELETE_ROLES, PUBLISH_ROLES).
 * Duraklar aynı şehirdeki eser/mekanlardan seçilir; sunucu aynı-şehir +
 * sıralı order + visitTimeMin 1..600 doğrulamasını bağlayıcı yapar.
 */
export default async function AdminRoutesPage() {
  const session = await requireAdminPageSession();
  if (!canAccessNavItem(session.user.role, '/admin/routes')) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  const cities = await getAuthorizedCities(session.adminUserId, session.user.role);
  return <RoutesManager role={session.user.role} cities={cities} />;
}
