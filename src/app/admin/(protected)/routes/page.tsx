import { requireAdminPageSession } from '@/lib/admin-ui/server-data';
import { canAccessNavItem } from '@/lib/admin-ui/navigation';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { ComingSoon } from '@/components/admin/ComingSoon';

/**
 * /admin/routes — Rota Yönetimi (spec §5.3, §5.4 "Rota Yönetimi").
 *
 * Placeholder: veri işleme ve API bağımlılığı YOKTUR. Rol kapısı
 * canAccessNavItem (UX); bağlayıcı yetki modülün API'leri geldiğinde
 * sunucuda requireRole ile uygulanır. Modül geldiğinde: duraklar aynı
 * şehirde olmalı, rota slug'ı unique, transportMode whitelist ile
 * doğrulanır; sponsor önerileri rota içeriğini bozamaz.
 */
export default async function AdminRoutesPage() {
  const session = await requireAdminPageSession();
  if (!canAccessNavItem(session.user.role, '/admin/routes')) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  return (
    <ComingSoon
      title="Rotalar"
      description="Şehir içi kültürel rotaların yönetimi (durak sırası, ulaşım modu, açıklamalar). Duraklar yalnızca aynı şehirdeki eserlerden seçilebilir."
    />
  );
}
