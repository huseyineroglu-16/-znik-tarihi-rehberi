import { requireAdminPageSession } from '@/lib/admin-ui/server-data';
import { canManageCities } from '@/lib/admin-ui/permissions';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { ComingSoon } from '@/components/admin/ComingSoon';

/**
 * /admin/cities — Şehir Yönetimi (spec §5.3, §5.4 "Şehir Yönetimi").
 *
 * Placeholder: veri işleme ve API bağımlılığı YOKTUR. Rol kapısı
 * kanonik yetenek matrisinden (permissions.ts canManageCities —
 * SUPER_ADMIN). Modül geldiğinde: slug unique + URL-safe,
 * boundingBox/center doğrulaması, kapak görseli güvenli upload akışından
 * geçer; published=false şehir public API'de görünmez.
 */
export default async function AdminCitiesPage() {
  const session = await requireAdminPageSession();
  if (!canManageCities(session.user.role)) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  return (
    <ComingSoon
      title="Şehirler"
      description="Çok şehre hazır şehir yönetimi (slug, sınır kutusu, merkez, kapak görseli). v1 tek şehirli çalışır; tüm veri şehir kapsamlı kalır."
    />
  );
}
