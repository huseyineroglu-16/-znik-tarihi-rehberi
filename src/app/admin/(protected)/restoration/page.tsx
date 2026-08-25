import { requireAdminPageSession } from '@/lib/admin-ui/server-data';
import { canAccessNavItem } from '@/lib/admin-ui/navigation';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { ComingSoon } from '@/components/admin/ComingSoon';

/**
 * /admin/restoration — Restorasyon (spec §5.3 menü öğesi).
 *
 * Placeholder: veri işleme ve API bağımlılığı YOKTUR. Rol kapısı
 * canAccessNavItem (UX); bağlayıcı yetki modülün API'leri geldiğinde
 * sunucuda requireRole ile uygulanır.
 */
export default async function AdminRestorationPage() {
  const session = await requireAdminPageSession();
  if (!canAccessNavItem(session.user.role, '/admin/restoration')) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  return (
    <ComingSoon
      title="Restorasyon"
      description="Eser restorasyon süreçlerinin takibi (dönem, durum, belge ve fotoğraf arşivi). Restorasyon kayıtları tarihi eser içeriklerine bağlıdır."
    />
  );
}
