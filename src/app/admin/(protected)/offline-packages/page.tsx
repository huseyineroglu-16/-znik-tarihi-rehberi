import { requireAdminPageSession } from '@/lib/admin-ui/server-data';
import { canAccessNavItem } from '@/lib/admin-ui/navigation';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { ComingSoon } from '@/components/admin/ComingSoon';

/**
 * /admin/offline-packages — Offline Paketler (spec §5.3 menü öğesi; §15
 * offline paket kuralları).
 *
 * Placeholder: veri işleme ve API bağımlılığı YOKTUR. Rol kapısı
 * canAccessNavItem (UX); bağlayıcı yetki modülün API'leri geldiğinde
 * sunucuda requireRole ile uygulanır. Paket aktivasyonu istemcide
 * checksum doğrulaması gerektirir (spec §15.3) — bu kural modül
 * geldiğinde public-web/PWA tarafıyla birlikte işletilir.
 */
export default async function AdminOfflinePackagesPage() {
  const session = await requireAdminPageSession();
  if (!canAccessNavItem(session.user.role, '/admin/offline-packages')) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  return (
    <ComingSoon
      title="Offline Paketler"
      description="Şehir bazlı offline içerik paketlerinin oluşturulması ve sürümlendirilmesi. Paket bütünlüğü checksum ile doğrulanır; aktivasyon öncesi imza/bütünlük kontrolü zorunludur."
    />
  );
}
