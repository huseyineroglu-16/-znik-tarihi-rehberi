import { ApiError } from '@/lib/api-security/safeError';
import { validateCitySlug } from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';

/**
 * GET /api/cities/{citySlug}/offline-packages (spec §14.3 tüketim tarafı).
 *
 * Şehrin İNDİRİLEBİLİR offline paket manifest'lerini listeler. Her kayıt
 * OfflinePackageManifest kontratına uyar (versiyon + SHA-256 checksum +
 * HTTPS URL + boyut); aktivasyon öncesi checksum doğrulaması CLIENT
 * StorageProvider'da ZORUNLUDUR (spec §14.3 — sunucu yalnızca manifest
 * sağlar, güvenlik kontrolü indirme tarafında da tekrar yapılır).
 *
 * Güvenlik:
 *  - Yalnızca PUBLISHED şehir (varlık sızdırma yok; unpublished → 404).
 *  - Paket ÜRETİM tarafı (admin, versiyonlu paket oluşturma + checksum)
 *    Faz 8'de gelir; o zamana kadar liste bilinçli olarak BOŞTUR. Bu
 *    endpoint sözleşmeyi şimdiden sabitler ki UI/testler gerçek veriye
 *    geçişte değişmesin.
 *  - Rate limit: publicRead (IP bazlı).
 */

export const GET = withApiHandler<{ citySlug: string }>(
  { rateLimit: 'publicRead', methods: ['GET'] },
  async ({ params }) => {
    const citySlug = validateCitySlug(params.citySlug);
    const city = await findPublishedCityBySlug(citySlug);
    if (!city) {
      throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    }

    // Faz 8 (offline paket üretimi) kadar boş liste — published-only sözleşme.
    return Response.json({ packages: [] });
  },
);
