import type { Metadata } from 'next';
import { isAllowedCdnUrl } from '@/lib/seo/cdn-assets';
import { ViewerEmbed } from '@/components/model3d/ViewerEmbed';
import { isValidSha256Checksum } from '@/lib/upload/checksum';

/**
 * /3d-viewer — Model3DViewer'ın sandbox iframe'i içinde açtığı GLB gömme
 * sayfası (spec §10.5).
 *
 * Güvenlik:
 *  - `src` parametresi SERVER-SIDE CDN allowlist doğrulamasından geçer
 *    (kanonik isAllowedCdnUrl); allowlist dışı URL → hata görünümü, model
 *    YÜKLENMEZ. Bileşen (istemci) ve CSP (connect-src) ek katmanlardır.
 *  - Bu sayfa yalnızca iframe içi gömme amaçlıdır → noindex (SEO yüzeyi
 *    DEĞİLDİR; public-web sayfa kabuğundan ayrı, map-3d-pwa davranış sayfası).
 *  - Sayfa hiçbir kimlik/çerez bağlamı kullanmaz (iframe sandbox'ı zaten
 *    opaque origin'de çalıştırır).
 */
export const metadata: Metadata = {
  title: '3D Viewer',
  robots: { index: false, follow: false },
};

export default async function ThreeDViewerPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const raw = params.src;
  const src = Array.isArray(raw) ? raw[0] : raw;
  const rawChecksum = params.checksum;
  const checksum = Array.isArray(rawChecksum) ? rawChecksum[0] : rawChecksum;

  if (!isAllowedCdnUrl(src) || !isValidSha256Checksum(checksum)) {
    return (
      <main data-3d-viewer-error="">
        <p>3D model yüklenemedi: güvenilmeyen kaynak.</p>
      </main>
    );
  }

  return (
    <main data-3d-viewer="">
       <ViewerEmbed glbUrl={src} fileChecksum={checksum} />
    </main>
  );
}
