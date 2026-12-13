import { requireAdminPageSession, getAuthorizedCities, getAuthorizedSites } from '@/lib/admin-ui/server-data';
import { canAccessNavItem } from '@/lib/admin-ui/navigation';
import { AccessDeniedPanel } from '@/components/admin/AccessDeniedPanel';
import { MediaUploadForm } from '@/components/admin/MediaUploadForm';
import { MediaStatusList } from '@/components/admin/MediaStatusList';
import styles from '@/components/admin/admin.module.css';

/**
 * /admin/audios — Ses kayıtları yönetimi (spec §5.4, §8.4).
 *
 * Upload: POST /api/admin/audios (multipart; MP3/AAC/WAV/M4A). Süre
 * SUNUCUDA ölçülür; dil kodu whitelist (tr/en); transcript sunucuda
 * sanitize edilir. Public yayın için admin onayı zorunludur (§5.4).
 */
export default async function AdminAudiosPage() {
  const session = await requireAdminPageSession();
  if (!canAccessNavItem(session.user.role, '/admin/audios')) {
    return <AccessDeniedPanel role={session.user.role} />;
  }
  const [cities, sites] = await Promise.all([
    getAuthorizedCities(session.adminUserId, session.user.role),
    getAuthorizedSites(session.adminUserId, session.user.role),
  ]);

  return (
    <section aria-labelledby="audios-title">
      <h1 className={styles.pageTitle} id="audios-title">
        Ses Kayıtları
      </h1>
      <p className={styles.pageDesc}>
        MP3/AAC/WAV/M4A; süre ve boyut limitleri sunucuda denetlenir. Kayıtlar onay akışı
        olmadan yayınlanamaz.
      </p>
      <MediaUploadForm variant="audio" role={session.user.role} cities={cities} sites={sites} />
      <MediaStatusList mediaType="audio" role={session.user.role} title="Ses Kayıtları — Durum" />
    </section>
  );
}
