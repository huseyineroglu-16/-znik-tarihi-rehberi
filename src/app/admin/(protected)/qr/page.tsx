import { requireAdminPageSession } from '@/lib/admin-ui/server-data';
import { canAccessNavItem } from '@/lib/admin-ui/navigation';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { ComingSoon } from '@/components/admin/ComingSoon';

/**
 * /admin/qr — QR Kodlar (spec §5.3 menü öğesi).
 *
 * Placeholder: veri işleme ve API bağımlılığı YOKTUR. Rol kapısı
 * canAccessNavItem (UX); bağlayıcı yetki modülün API'leri geldiğinde
 * sunucuda requireRole ile uygulanır. QR hedef URL'leri yalnızca
 * uygulamanın kendi public canonical URL uzayından üretilecektir
 * (açık yönlendirme YASAK — spec §9.4).
 */
export default async function AdminQrPage() {
  const session = await requireAdminPageSession();
  if (!canAccessNavItem(session.user.role, '/admin/qr')) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  return (
    <ComingSoon
      title="QR Kodlar"
      description="Eser ve rota sayfaları için QR kod üretimi ve yönetimi. Kodlar yalnızca uygulamanın kendi public sayfa adreslerine işaret eder."
    />
  );
}
