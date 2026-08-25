import { requireAdminPageSession, getAuthorizedCities } from '@/lib/admin-ui/server-data';
import { SitesManager } from '@/components/admin/SitesManager';

/**
 * /admin/sites — Eser yönetimi (spec §5.4 "Eser Yönetimi", §8.4).
 *
 * Erişim UX'i: menü görünürlüğü navigation.ts ile (Sponsor Manager
 * görmez); sayfa verisi (yetkili şehirler) oturumdan türetilir. Asıl
 * yetki kontrolü sites API'sinde requireRole + cityAccess ile yapılır.
 */
export default async function AdminSitesPage() {
  const session = await requireAdminPageSession();
  const cities = await getAuthorizedCities(session.adminUserId, session.user.role);
  return <SitesManager role={session.user.role} cities={cities} />;
}
