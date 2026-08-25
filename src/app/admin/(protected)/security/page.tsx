import { requireAdminPageSession } from '@/lib/admin-ui/server-data';
import { canAccessNavItem } from '@/lib/admin-ui/navigation';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { ComingSoon } from '@/components/admin/ComingSoon';

/**
 * /admin/security — Güvenlik Ayarları (spec §5.3; §5.1 Super Admin).
 *
 * Placeholder: veri işleme ve API bağımlılığı YOKTUR. Rol kapısı
 * canAccessNavItem (UX); bağlayıcı yetki modülün API'leri geldiğinde
 * sunucuda requireRole ile uygulanır. Bu ekran MFA zorunluluğu,
 * oturum/parola politikaları ve IP kısıtlarını yönetecektir; mevcut
 * politikalar kanonik auth-rbac primitiflerinde tanımlıdır.
 */
export default async function AdminSecurityPage() {
  const session = await requireAdminPageSession();
  if (!canAccessNavItem(session.user.role, '/admin/security')) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  return (
    <ComingSoon
      title="Güvenlik Ayarları"
      description="MFA zorunluluğu, oturum ve parola politikaları, IP kısıtları. Politika uygulaması kanonik auth katmanında merkezi olarak yürütülür."
    />
  );
}
