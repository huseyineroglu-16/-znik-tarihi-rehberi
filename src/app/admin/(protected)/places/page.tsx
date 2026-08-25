import { requireAdminPageSession, getAuthorizedCities } from '@/lib/admin-ui/server-data';
import { PlacesManager } from '@/components/admin/PlacesManager';

/**
 * /admin/places — Mekanlar & Sponsorluklar (spec §5.4, §8.4).
 *
 * Sponsor Manager'ın tek içerik yüzeyi; tarihi eser ekranları menüde
 * gizlidir (navigation.ts). Sponsorluk kuralları (tarih/radius/priority/
 * label) sunucuda bağlayıcıdır — UI yalnızca UX uyarıları gösterir.
 */
export default async function AdminPlacesPage() {
  const session = await requireAdminPageSession();
  const cities = await getAuthorizedCities(session.adminUserId, session.user.role);
  return <PlacesManager role={session.user.role} cities={cities} />;
}
