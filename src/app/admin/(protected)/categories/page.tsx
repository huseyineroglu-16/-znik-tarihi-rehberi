import { requireAdminPageSession, getAuthorizedCities } from '@/lib/admin-ui/server-data';
import { CategoriesManager } from '@/components/admin/CategoriesManager';

export default async function AdminCategoriesPage() {
  const session = await requireAdminPageSession();
  const cities = await getAuthorizedCities(session.adminUserId, session.user.role);
  return <CategoriesManager role={session.user.role} cities={cities} />;
}