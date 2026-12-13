import { requireAdminPageSession, getAuthorizedCities, getAuthorizedSites } from '@/lib/admin-ui/server-data';
import { canAccessNavItem } from '@/lib/admin-ui/navigation';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { MediaUploadForm } from '@/components/admin/MediaUploadForm';
import { MediaStatusList } from '@/components/admin/MediaStatusList';
import styles from '@/components/admin/admin.module.css';

/**
 * /admin/models — 3D Model yönetimi (spec §5.4 "3D Model Yönetimi", §8.4).
 *
 * Upload: POST /api/admin/map-models (bağımsız) + POST /api/admin/sites/{id}/models
 * (esere bağlı) — multipart alan adları backend sözleşmesiyle birebir.
 * Durum listesi: approve/reject/publish/unpublish (media endpoint'leri).
 * Upload güvenliği tamamen sunucuda (karantina + malware scan + publish
 * gate) — bu ekran sunucu kontrollerini bypass EDEMEZ.
 */
export default async function AdminModelsPage() {
  const session = await requireAdminPageSession();
  if (!canAccessNavItem(session.user.role, '/admin/models')) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  const [cities, sites] = await Promise.all([
    getAuthorizedCities(session.adminUserId, session.user.role),
    getAuthorizedSites(session.adminUserId, session.user.role),
  ]);

  return (
    <section aria-labelledby="models-title">
      <h1 className={styles.pageTitle} id="models-title">
        3D Modeller
      </h1>
      <p className={styles.pageDesc}>
        GLB/GLTF modelleri; poster zorunludur. Yüklemeler karantinaya alınır, malware taraması
        sonrası onay akışıyla yayınlanır (spec §10).
      </p>
      <MediaUploadForm variant="map_model" role={session.user.role} cities={cities} sites={sites} />
      <MediaUploadForm variant="site_model" role={session.user.role} cities={cities} sites={sites} />
      <MediaStatusList mediaType="map_model" role={session.user.role} title="Harita Modelleri — Durum" />
      <MediaStatusList mediaType="site_model" role={session.user.role} title="Eser Modelleri — Durum" />
    </section>
  );
}
