import { requireAdminPageSession } from '@/lib/admin-ui/server-data';
import { canAccessNavItem } from '@/lib/admin-ui/navigation';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { ComingSoon } from '@/components/admin/ComingSoon';

/**
 * /admin/events — Etkinlikler (spec §5.3 menü öğesi; modül Faz 8B sonrası).
 *
 * Placeholder: veri işleme ve API bağımlılığı YOKTUR. Rol kapısı
 * canAccessNavItem (UX); bağlayıcı yetki modülün API'leri geldiğinde
 * sunucuda requireRole ile uygulanır.
 */
export default async function AdminEventsPage() {
  const session = await requireAdminPageSession();
  if (!canAccessNavItem(session.user.role, '/admin/events')) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  return (
    <ComingSoon
      title="Etkinlikler"
      description="Şehir bazlı etkinlik yönetimi (oluşturma, yayınlama, takvim). Etkinlik kayıtları yalnızca onaylı ve yayınlanmış durumda public API'de görünür."
    />
  );
}
