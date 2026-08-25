import { requireAdminPageSession } from '@/lib/admin-ui/server-data';
import { canAccessNavItem } from '@/lib/admin-ui/navigation';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { ComingSoon } from '@/components/admin/ComingSoon';

/**
 * /admin/photo-points — Fotoğraf Noktaları (spec §5.3, §5.4).
 *
 * Placeholder: veri işleme ve API bağımlılığı YOKTUR. Rol kapısı
 * canAccessNavItem (UX); bağlayıcı yetki modülün API'leri geldiğinde
 * sunucuda requireRole ile uygulanır. Modül geldiğinde: konum
 * doğrulaması, örnek görsel güvenli upload akışından geçer,
 * bestTime/bestAngle alanları sanitize edilir.
 */
export default async function AdminPhotoPointsPage() {
  const session = await requireAdminPageSession();
  if (!canAccessNavItem(session.user.role, '/admin/photo-points')) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  return (
    <ComingSoon
      title="Fotoğraf Noktaları"
      description="En iyi fotoğraf çekim noktalarının yönetimi (konum, en iyi zaman/açı, örnek görsel). Görseller güvenli upload ve moderasyon akışından geçer."
    />
  );
}
