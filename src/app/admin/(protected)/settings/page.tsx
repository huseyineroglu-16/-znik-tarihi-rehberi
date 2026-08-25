import { requireAdminPageSession } from '@/lib/admin-ui/server-data';
import { canAccessNavItem } from '@/lib/admin-ui/navigation';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { ComingSoon } from '@/components/admin/ComingSoon';

/**
 * /admin/settings — Ayarlar (spec §5.3; §5.1 sistem ayarları Super Admin).
 *
 * Placeholder: veri işleme ve API bağımlılığı YOKTUR. Rol kapısı
 * canAccessNavItem (UX); bağlayıcı yetki modülün API'leri geldiğinde
 * sunucuda requireRole ile uygulanır. Ayarlarda secret DEĞERLERİ
 * görüntülenmez — yalnızca yapılandırma anahtarları yönetilir.
 */
export default async function AdminSettingsPage() {
  const session = await requireAdminPageSession();
  if (!canAccessNavItem(session.user.role, '/admin/settings')) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  return (
    <ComingSoon
      title="Ayarlar"
      description="Sistem ve içerik ayarları (dil yapılandırması, harita görünürlük tercihleri, varsayılan değerler). Gizli anahtar (secret) değerleri bu ekranda asla gösterilmez."
    />
  );
}
