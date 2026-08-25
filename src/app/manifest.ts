import type { MetadataRoute } from 'next';

/**
 * PWA Web App Manifest (spec §14.1) — Next MetadataRoute üzerinden
 * /manifest.webmanifest olarak sunulur.
 *
 * Güvenlik (spec §14.1):
 *  - Yalnızca GEREKLİ alanlar (gereksiz izin/shortcuts YOK).
 *  - start_url INTERNAL: varsayılan şehir yolu (env-driven, fallback /iznik).
 *  - scope: '/' (uygulama tüm siteye kilitlenir, dışarı açılmaz).
 *  - display: standalone.
 *  - İkonlar YEREL (self origin → HTTPS-güvenli) varlıklardır; dış domain
 *    referansı YOK.
 */

const DEFAULT_CITY_SLUG = process.env.NEXT_PUBLIC_DEFAULT_CITY_SLUG ?? 'iznik';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'İznik 3D Tarihi Rehber',
    short_name: 'İznik Rehber',
    description:
      'İznik tarihi yapılarını 3D modeller, sesli rehber ve rotalarla keşfedin.',
    start_url: `/${DEFAULT_CITY_SLUG}`,
    scope: '/',
    display: 'standalone',
    background_color: '#1c1c22',
    theme_color: '#0f5e4b',
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
