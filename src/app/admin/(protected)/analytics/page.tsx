import { requireAdminPageSession } from '@/lib/admin-ui/server-data';
import { canViewAnalytics } from '@/lib/admin-ui/permissions';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { ComingSoon } from '@/components/admin/ComingSoon';

/**
 * /admin/analytics — Analitik (spec §5.3, §5.1 Analyst read-only).
 *
 * Placeholder: veri işleme ve API bağımlılığı YOKTUR. Rol kapısı
 * kanonik yetenek matrisinden (permissions.ts canViewAnalytics —
 * SUPER_ADMIN|ANALYST). Analitik verileri anonimleştirilmiştir (§5.4);
 * ekran hiçbir kimlik/kişisel veri göstermeyecektir.
 */
export default async function AdminAnalyticsPage() {
  const session = await requireAdminPageSession();
  if (!canViewAnalytics(session.user.role)) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  return (
    <ComingSoon
      title="Analitik"
      description="Anonimleştirilmiş kullanım metrikleri (görüntüleme, rota tamamlama, dil dağılımı). Veriler yalnızca yetkili şehirler kapsamında ve toplu/anonim olarak sunulur."
    />
  );
}
