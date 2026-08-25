import type { MetadataRoute } from 'next';

/**
 * robots.txt — spec §13.5 (politika sahibi: seo-multicity).
 *
 * - Public içerikler allow
 * - /admin ve /api/admin disallow
 * - Sitemap referansı yalnızca trusted host tanımlıysa eklenir.
 */
export default function robots(): MetadataRoute.Robots {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  const trustedSitemap =
    siteUrl && /^https:\/\//.test(siteUrl) ? `${siteUrl}/sitemap.xml` : undefined;

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/admin', '/api/admin'],
      },
    ],
    ...(trustedSitemap ? { sitemap: trustedSitemap } : {}),
  };
}
