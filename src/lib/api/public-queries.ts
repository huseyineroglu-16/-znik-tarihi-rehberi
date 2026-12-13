import { prisma } from '@/lib/db/prisma';
import { isValidSha256Checksum } from '@/lib/upload/checksum';
import {
  publishedAudiosWhere,
  publishedCityWhere,
  publishedMapModelsWhere,
  publishedPhotoPointsWhere,
  publishedPlacesWhere,
  publishedRoutesWhere,
  publishedScope,
  publishedSiteModelsWhere,
  publishedSitesWhere,
} from '@/lib/db/published';
import { filterAllowedCdnUrls, isAllowedCdnUrl } from '@/lib/seo/cdn-assets';
import { getSiteRatingStats, getSiteRatingStatsBatch } from './site-ratings';

/**
 * Public API + public sayfa (server component) ortak sorgu yardımcıları
 * (backend-api sahipliği; public-web sayfaları bunları YENİDEN KULLANIR —
 * yerel published where kopyası YASAK, AGENTS.md §4).
 *
 * Tüm sorgular iki katman kanonik published filtresi kullanır (lib/db/published):
 *  1. Kaynak published (+ soft-delete yok),
 *  2. Üst şehir published.
 * Bulunamayan/unpublished içerik → null (çağıran sayfa 404 verir; varlık
 * sızdırma yok). Internal id/createdBy/updatedBy/moderation alanları
 * SEÇİLMEZ (spec §8.5 output security).
 */

export interface PublicCityRecord {
  id: string;
  slug: string;
  name: unknown;
  country: string;
  centerLat: number;
  centerLng: number;
  defaultZoom: number;
  boundingBox: unknown;
  supportedLangs: string[];
  defaultLang: string;
  coverImage: string | null;
  themeColor: string | null;
  publishedAt: Date | null;
}

const CITY_SELECT = {
  id: true,
  slug: true,
  name: true,
  country: true,
  centerLat: true,
  centerLng: true,
  defaultZoom: true,
  boundingBox: true,
  supportedLangs: true,
  defaultLang: true,
  coverImage: true,
  themeColor: true,
  publishedAt: true,
} as const;

/** Published şehri slug ile bulur; yoksa/unpublished ise null. */
export async function findPublishedCityBySlug(
  citySlug: string,
): Promise<PublicCityRecord | null> {
  const city = await prisma.city.findFirst({
    where: { slug: citySlug, ...publishedCityWhere() },
    select: CITY_SELECT,
  });
  if (!city) return null;
  return {
    ...city,
    coverImage: isAllowedCdnUrl(city.coverImage) ? city.coverImage : null,
  };
}

// ═════════════════════════ Eserler (Site) ═════════════════════════

/** Sayfa listeleri için üst sınır (bounded, deterministik — spec §8.1 ruhu). */
export const MAX_LIST_TAKE = 500;

export interface PublicSiteListItem {
  slug: string;
  name: unknown;
  category: string;
  periods: string[];
  shortDescription: unknown;
  lat: number;
  lng: number;
  featured: boolean;
  coverImage: string | null;
  ratingAverage: number | null;
  ratingCount: number;
}

const SITE_LIST_SELECT = {
  id: true,
  slug: true,
  name: true,
  category: true,
  periods: true,
  shortDescription: true,
  lat: true,
  lng: true,
  featured: true,
  coverImage: true,
} as const;

/** Published eser listesi (şehir published zorunlu). */
export async function listPublishedSites(
  cityId: string,
  options?: { category?: string; featuredOnly?: boolean; take?: number },
): Promise<PublicSiteListItem[]> {
  const sites = await prisma.site.findMany({
    where: publishedSitesWhere(cityId, {
      ...(options?.category ? { category: options.category } : {}),
      ...(options?.featuredOnly ? { featured: true } : {}),
    }),
    select: SITE_LIST_SELECT,
    orderBy: [{ featured: 'desc' }, { slug: 'asc' }],
    take: Math.min(options?.take ?? MAX_LIST_TAKE, MAX_LIST_TAKE),
  });

  const siteIds = sites.map((s) => s.id);
  const ratingMap = await getSiteRatingStatsBatch(siteIds);

  return sites.map((site) => {
    const rating = ratingMap.get(site.id);
    return {
      slug: site.slug,
      name: site.name,
      category: site.category,
      periods: site.periods,
      shortDescription: site.shortDescription,
      lat: site.lat,
      lng: site.lng,
      featured: site.featured,
      coverImage: isAllowedCdnUrl(site.coverImage) ? site.coverImage : null,
      ratingAverage: rating?.average ?? null,
      ratingCount: rating?.count ?? 0,
    };
  });
}

/** Published eserlerin kategori seti — kesfet sayfası sunucu tarafı
 *  filtre whitelist'i (DB'den türetilir; değer seti icat EDİLMEZ). */
export async function listPublishedSiteCategories(
  cityId: string,
): Promise<string[]> {
  const rows = await prisma.site.findMany({
    where: publishedSitesWhere(cityId),
    select: { category: true },
    distinct: ['category'],
    orderBy: { category: 'asc' },
    take: MAX_LIST_TAKE,
  });
  return rows.map((row) => row.category);
}

export interface PublicSiteDetail {
  slug: string;
  name: unknown;
  alternativeNames: string[];
  category: string;
  periods: string[];
  shortDescription: unknown;
  longDescription: unknown;
  story: unknown;
  childDescription: unknown;
  lat: number;
  lng: number;
  address: string | null;
  visitDurationMin: number | null;
  openingHours: unknown;
  ticket: unknown;
  accessibility: unknown;
  restorationStatus: string;
  featured: boolean;
  metaTitle: string | null;
  metaDescription: string | null;
  coverImage: string | null;
  gallery: string[];
  updatedAt: Date;
  ratingAverage: number | null;
  ratingCount: number;
  /** Yalnız published + APPROVED + CLEAN modeller (§7.2, §7.5) — 3D yuvası. */
  models: {
    id: string;
    name: unknown;
    posterUrl: string;
    glbUrl: string;
    lowGlbUrl: string | null;
    fileChecksum: string;
    lowModelFileChecksum?: string | null;
    posterFileChecksum?: string | null;
  }[];
  /** Yalnız published sesler — ses anlatım yuvası (Faz 6: URL/süre/metin). */
  audios: {
    id: string;
    lang: string;
    type: string;
    title: unknown;
    url: string;
    durationSec: number;
    transcript: unknown;
  }[];
}

/** Published eser detayı; draft/unpublished → null (URL tahminiyla erişilemez). */
export async function findPublishedSiteBySlug(
  cityId: string,
  siteSlug: string,
): Promise<PublicSiteDetail | null> {
  const site = await prisma.site.findFirst({
    where: publishedSitesWhere(cityId, { slug: siteSlug }),
    select: {
      id: true,
      slug: true,
      name: true,
      alternativeNames: true,
      category: true,
      periods: true,
      shortDescription: true,
      longDescription: true,
      story: true,
      childDescription: true,
      lat: true,
      lng: true,
      address: true,
      visitDurationMin: true,
      openingHours: true,
      ticket: true,
      accessibility: true,
      restorationStatus: true,
      featured: true,
      metaTitle: true,
      metaDescription: true,
      coverImage: true,
      gallery: true,
      updatedAt: true,
      models: {
        where: publishedSiteModelsWhere(undefined),
        select: {
          id: true,
          name: true,
          posterUrl: true,
           glbUrl: true,
           lowGlbUrl: true,
           modelFileChecksum: true,
            lowModelFileChecksum: true,
            posterFileChecksum: true,
            fileChecksum: true,
        },
        take: 50,
      },
      audios: {
        where: publishedAudiosWhere(),
        select: {
          id: true,
          lang: true,
          type: true,
          title: true,
          url: true,
          durationSec: true,
          transcript: true,
        },
        take: 50,
      },
    },
  });
  if (!site) return null;

  const { id: _id, ...siteData } = site;
  const ratingStats = await getSiteRatingStats(site.id);

  return {
    ...siteData,
    coverImage: isAllowedCdnUrl(site.coverImage) ? site.coverImage : null,
    gallery: filterAllowedCdnUrls(site.gallery),
    ratingAverage: ratingStats?.average ?? null,
    ratingCount: ratingStats?.count ?? 0,
    models: site.models
      .filter((model) =>
        isValidSha256Checksum(model.modelFileChecksum ?? model.fileChecksum) &&
        hasAllowedPublicModelUrls(model),
      )
      .map((model) => ({
        id: model.id,
        name: model.name,
        posterUrl: model.posterUrl,
        glbUrl: model.glbUrl,
         lowGlbUrl: model.lowGlbUrl && isValidSha256Checksum(model.lowModelFileChecksum)
           ? model.lowGlbUrl
           : null,
         fileChecksum: (model.modelFileChecksum ?? model.fileChecksum) as string,
         ...(model.lowGlbUrl && isValidSha256Checksum(model.lowModelFileChecksum)
           ? { lowModelFileChecksum: model.lowModelFileChecksum }
           : {}),
         ...(isValidSha256Checksum(model.posterFileChecksum)
           ? { posterFileChecksum: model.posterFileChecksum }
           : {}),
      })),
    audios: site.audios.filter((audio) => isAllowedCdnUrl(audio.url)),
  };
}

// ═════════════════════════ Rotalar (RouteTemplate) ═════════════════════════

export interface PublicRouteListItem {
  slug: string;
  name: unknown;
  description: unknown;
  theme: string | null;
  transport: string;
  durationMin: number | null;
  difficulty: string | null;
  accessible: boolean;
  featured: boolean;
  updatedAt: Date;
}

const ROUTE_LIST_SELECT = {
  slug: true,
  name: true,
  description: true,
  theme: true,
  transport: true,
  durationMin: true,
  difficulty: true,
  accessible: true,
  featured: true,
  updatedAt: true,
} as const;

/** Published rota listesi (şehir published zorunlu). */
export async function listPublishedRoutes(
  cityId: string,
): Promise<PublicRouteListItem[]> {
  return prisma.routeTemplate.findMany({
    where: publishedRoutesWhere(cityId),
    select: ROUTE_LIST_SELECT,
    orderBy: [{ featured: 'desc' }, { slug: 'asc' }],
    take: MAX_LIST_TAKE,
  });
}

export interface PublicRouteStop {
  order: number;
  visitTimeMin: number | null;
  note: unknown;
  site: { slug: string; name: unknown; lat: number; lng: number } | null;
  place: { slug: string; name: unknown; lat: number; lng: number } | null;
  photoPoint: { name: unknown; lat: number; lng: number } | null;
}

export interface PublicRouteDetail extends PublicRouteListItem {
  geometry: unknown;
  stops: PublicRouteStop[];
}

/**
 * Published rota detayı. Durak filtresi: hedef varlık (site/place/fotoğraf
 * noktası) unpublished ise durak HİÇ döndürülmez — published rota içinde
 * draft içerik adı/verisi SIZMAZ (spec §13.2 draft erişilemezliği; hedef
 * where'leri kanonik published helper'lardan inşa edilir).
 */
export async function findPublishedRouteBySlug(
  cityId: string,
  routeSlug: string,
): Promise<PublicRouteDetail | null> {
  return prisma.routeTemplate.findFirst({
    where: publishedRoutesWhere(cityId, { slug: routeSlug }),
    select: {
      ...ROUTE_LIST_SELECT,
      geometry: true,
      stops: {
        orderBy: { order: 'asc' },
        where: {
          OR: [
            { siteId: null, placeId: null, photoPointId: null },
            { site: publishedScope() },
            { place: publishedPlacesWhere(undefined) },
            { photoPoint: publishedPhotoPointsWhere(undefined) },
          ],
        },
        select: {
          order: true,
          visitTimeMin: true,
          note: true,
          site: { select: { slug: true, name: true, lat: true, lng: true } },
          place: { select: { slug: true, name: true, lat: true, lng: true } },
          photoPoint: { select: { name: true, lat: true, lng: true } },
        },
      },
    },
  });
}

// ═════════════════════════ Mekanlar (Place) ═════════════════════════

export interface PublicPlaceListItem {
  slug: string;
  name: unknown;
  category: string;
  tags: string[];
  description: unknown;
  lat: number;
  lng: number;
  address: string | null;
  phone: string | null;
  website: string | null;
  priceLevel: string | null;
  familyFriendly: boolean;
  outdoor: boolean;
  indoor: boolean;
  updatedAt: Date;
}

const PLACE_LIST_SELECT = {
  slug: true,
  name: true,
  category: true,
  tags: true,
  description: true,
  lat: true,
  lng: true,
  address: true,
  phone: true,
  website: true,
  priceLevel: true,
  familyFriendly: true,
  outdoor: true,
  indoor: true,
  updatedAt: true,
} as const;

/**
 * Published mekan listesi; kategori whitelist'i (spec §12.2) çağıran
 * sayfada tanımlıdır ve `categories` olarak buraya gelir.
 */
export async function listPublishedPlaces(
  cityId: string,
  categories?: readonly string[],
): Promise<PublicPlaceListItem[]> {
  return prisma.place.findMany({
    where: publishedPlacesWhere(
      cityId,
      categories && categories.length > 0
        ? { category: { in: [...categories] } }
        : undefined,
    ),
    select: PLACE_LIST_SELECT,
    orderBy: [{ slug: 'asc' }],
    take: MAX_LIST_TAKE,
  });
}

/** Published mekan detayı; draft/unpublished → null. */
export async function findPublishedPlaceBySlug(
  cityId: string,
  placeSlug: string,
): Promise<PublicPlaceListItem | null> {
  return prisma.place.findFirst({
    where: publishedPlacesWhere(cityId, { slug: placeSlug }),
    select: PLACE_LIST_SELECT,
  });
}

// ═════════════════════════ Fotoğraf Noktaları ═════════════════════════

export interface PublicPhotoPointItem {
  name: unknown;
  description: unknown;
  lat: number;
  lng: number;
  bestTime: string | null;
  bestAngle: string | null;
}

/** Published fotoğraf noktaları (spec §5.4). */
export async function listPublishedPhotoPoints(
  cityId: string,
): Promise<PublicPhotoPointItem[]> {
  return prisma.photoPoint.findMany({
    where: publishedPhotoPointsWhere(cityId),
    select: {
      name: true,
      description: true,
      lat: true,
      lng: true,
      bestTime: true,
      bestAngle: true,
    },
    orderBy: { createdAt: 'asc' },
    take: MAX_LIST_TAKE,
  });
}

// ═════════════════════════ Harita 3D Modelleri (§7.6) ═════════════════════════

export interface PublicMapModelItem {
  id: string;
  name: unknown;
  /** Panel tür rozeti için kategori (§7.6 alanı; UI etiketi dışında kullanılmaz). */
  category: string;
  lat: number;
  lng: number;
  rotationX: number;
  rotationY: number;
  rotationZ: number;
  scale: number;
  altitudeOffset: number;
  minZoom: number;
  maxZoom: number;
  glbUrl: string;
  lowGlbUrl: string | null;
  posterUrl: string;
  /** Expected SHA-256 of the main GLB, exposed for client integrity checks. */
  fileChecksum: string;
  /** Expected SHA-256 of the optional low-poly GLB. */
  lowModelFileChecksum?: string | null;
  /** Expected SHA-256 of the required poster image. */
  posterFileChecksum?: string | null;
}

/**
 * A public model must have only browser-facing URLs from the canonical CDN
 * allowlist. Missing/invalid required assets fail closed; `null` is the only
 * valid value for the optional low-poly asset.
 */
export function hasAllowedPublicModelUrls(model: {
  glbUrl: unknown;
  lowGlbUrl: unknown;
  posterUrl: unknown;
  thumbnail?: unknown;
}): boolean {
  return (
    isAllowedCdnUrl(model.glbUrl) &&
    isAllowedCdnUrl(model.posterUrl) &&
    (model.lowGlbUrl === null || isAllowedCdnUrl(model.lowGlbUrl)) &&
    (model.thumbnail === undefined || model.thumbnail === null || isAllowedCdnUrl(model.thumbnail))
  );
}

/**
 * Published şehir genelinde 3D model yerleşimleri (harita yuvası; Faz 6).
 * Yalnız render alanları seçilir; moderation/scan/internal alanlar DÖNMEZ.
 */
export async function listPublishedMapModels(
  cityId: string,
): Promise<PublicMapModelItem[]> {
  const models = await prisma.mapModel3D.findMany({
    where: publishedMapModelsWhere(cityId),
    select: {
      id: true,
      name: true,
      category: true,
      lat: true,
      lng: true,
      rotationX: true,
      rotationY: true,
      rotationZ: true,
      scale: true,
      altitudeOffset: true,
      minZoom: true,
      maxZoom: true,
      glbUrl: true,
      lowGlbUrl: true,
       posterUrl: true,
       modelFileChecksum: true,
       lowModelFileChecksum: true,
       posterFileChecksum: true,
       fileChecksum: true,
    },
    orderBy: { name: 'asc' },
    take: MAX_LIST_TAKE,
  });
  return models
    .filter((model) =>
      isValidSha256Checksum(model.modelFileChecksum ?? model.fileChecksum) &&
      hasAllowedPublicModelUrls(model),
    )
    .map((model) => ({
      id: model.id,
      name: model.name,
      category: model.category,
      lat: model.lat,
      lng: model.lng,
      rotationX: model.rotationX,
      rotationY: model.rotationY,
      rotationZ: model.rotationZ,
      scale: model.scale,
      altitudeOffset: model.altitudeOffset,
      minZoom: model.minZoom,
      maxZoom: model.maxZoom,
      glbUrl: model.glbUrl,
      lowGlbUrl: model.lowGlbUrl && isValidSha256Checksum(model.lowModelFileChecksum)
        ? model.lowGlbUrl
        : null,
      posterUrl: model.posterUrl,
      fileChecksum: (model.modelFileChecksum ?? model.fileChecksum) as string,
      ...(model.lowGlbUrl && isValidSha256Checksum(model.lowModelFileChecksum)
        ? { lowModelFileChecksum: model.lowModelFileChecksum }
        : {}),
      ...(isValidSha256Checksum(model.posterFileChecksum)
        ? { posterFileChecksum: model.posterFileChecksum }
        : {}),
    }));
}
