import type { MetadataRoute } from 'next';
import { prisma } from '@/lib/db/prisma';
import {
  publishedCityWhere,
  publishedRoutesWhere,
  publishedSitesWhere,
} from '@/lib/db/published';
import { httpsOriginOrNull } from '@/lib/seo/site-url';

/**
 * Sitemap — spec §13.4 (politika sahibi: seo-multicity).
 *
 * - YALNIZCA published içerik: published şehirler + şehir başına published
 *   eserler (soft-delete hariç) ve published rotalar. Admin route'ları,
 *   draft/unpublished şehir/site/rota ve internal endpoint'ler ASLA girmez.
 * - URL'ler YALNIZ trusted host'tan (NEXT_PUBLIC_SITE_URL, https) üretilir;
 *   env tanımsız/geçersizse GÜVENLİ BOŞ sitemap (user-controlled URL YOK).
 * - Deterministic ve bounded: sabit sıralama + girdi üst sınırı.
 * - DB erişilemezse hata sızmaz (safe error): boş liste döner.
 */

export const dynamic = 'force-dynamic';

/** Bounded: varlık başına üst sınır (deterministik üretim). */
const SITEMAP_MAX_PER_TYPE = 5_000;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = httpsOriginOrNull(process.env.NEXT_PUBLIC_SITE_URL);
  if (!siteUrl) {
    // Trusted host tanımsız → user-controlled URL üretilmez (spec §13.3)
    return [];
  }

  try {
    const [cities, sites, routes] = await Promise.all([
      prisma.city.findMany({
        where: publishedCityWhere(), // kanonik published filtresi (spec §13.4)
        select: { slug: true, updatedAt: true },
        orderBy: { slug: 'asc' },
        take: SITEMAP_MAX_PER_TYPE,
      }),
      prisma.site.findMany({
        where: publishedSitesWhere(undefined), // site + üst şehir published, deletedAt null
        select: { slug: true, updatedAt: true, city: { select: { slug: true } } },
        orderBy: { slug: 'asc' },
        take: SITEMAP_MAX_PER_TYPE,
      }),
      prisma.routeTemplate.findMany({
        where: publishedRoutesWhere(undefined), // rota + üst şehir published
        select: { slug: true, updatedAt: true, city: { select: { slug: true } } },
        orderBy: { slug: 'asc' },
        take: SITEMAP_MAX_PER_TYPE,
      }),
    ]);

    return [
      ...cities.map((city) => ({
        url: `${siteUrl}/${city.slug}`,
        lastModified: city.updatedAt,
        changeFrequency: 'weekly' as const,
        priority: 0.8,
      })),
      ...sites.map((site) => ({
        url: `${siteUrl}/${site.city.slug}/eser/${site.slug}`,
        lastModified: site.updatedAt,
        changeFrequency: 'weekly' as const,
        priority: 0.7,
      })),
      ...routes.map((route) => ({
        url: `${siteUrl}/${route.city.slug}/rota/${route.slug}`,
        lastModified: route.updatedAt,
        changeFrequency: 'monthly' as const,
        priority: 0.6,
      })),
    ];
  } catch {
    // Safe error: DB erişilemezse boş sitemap — hata detayı sızmaz
    return [];
  }
}
