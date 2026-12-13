import type { Prisma } from '@prisma/client';

/**
 * TEK kanonik published-sorgu katmanı (spec §8.1 "Draft/unpublished içerik
 * public API'de dönmez"; Architect risk #3 — dağınık where YASAK).
 *
 * Sahiplik: backend-api. TÜM public sorgular bu helper'ları kullanır;
 * `published: true` içeren yerel where kopyaları YARATILMAZ (AGENTS.md §4).
 *
 * İki katman zorunludur:
 *  1. Kaynağın kendisi published (ve soft-delete edilmemiş) olmalı.
 *  2. Üst şehir published olmalı — unpublished şehirde published içerik
 *     public'e SIZMAZ (§21.3 "Unpublished city public API'de dönmez").
 */

/** City public where: yalnız published şehirler. */
export function publishedCityWhere(): Prisma.CityWhereInput {
  return { published: true };
}

/**
 * Site public where: published + soft-delete yok (§7.4 deletedAt).
 * `publishedScope()` kanonik adı budur.
 */
export function publishedScope(): Prisma.SiteWhereInput {
  return { published: true, deletedAt: null };
}

/** City-scoped public Site where: şehir published + site published. */
export function publishedSitesWhere(
  cityId: string | undefined,
  extra?: Prisma.SiteWhereInput,
): Prisma.SiteWhereInput {
  return {
    ...(extra ?? {}),
    ...publishedScope(),
    cityId,
    city: publishedCityWhere(),
  };
}

/**
 * City-scoped public MapModel3D where.
 *
 * moderationStatus=APPROVED + malwareScanStatus=CLEAN savunma derinliği
 * (§7.2, §10.4): publish-gate (upload-media-security) bu koşullar olmadan
 * publish'e izin vermez; sorgu katmanı da PENDING/INFECTED/ERROR kayıtları
 * published=true olsa bile ELER.
 */
export function publishedMapModelsWhere(
  cityId: string | undefined,
  extra?: Prisma.MapModel3DWhereInput,
): Prisma.MapModel3DWhereInput {
  return {
    ...(extra ?? {}),
    published: true,
    malwareScanStatus: 'CLEAN',
    moderationStatus: 'APPROVED',
    modelFileChecksum: { not: null },
    cityId,
    city: publishedCityWhere(),
  };
}

/** City-scoped public RouteTemplate where. */
export function publishedRoutesWhere(
  cityId: string | undefined,
  extra?: Prisma.RouteTemplateWhereInput,
): Prisma.RouteTemplateWhereInput {
  return {
    ...(extra ?? {}),
    published: true,
    cityId,
    city: publishedCityWhere(),
  };
}

/** City-scoped public Place where: published + soft-delete yok (§7.8
 * deletedAt — Site publishedScope() pattern'i ile hizalı). */
export function publishedPlacesWhere(
  cityId: string | undefined,
  extra?: Prisma.PlaceWhereInput,
): Prisma.PlaceWhereInput {
  return {
    ...(extra ?? {}),
    published: true,
    deletedAt: null,
    cityId,
    city: publishedCityWhere(),
  };
}

/**
 * City-scoped public Audio where.
 *
 * moderationStatus=APPROVED + malwareScanStatus=CLEAN savunma derinliği
 * (§7.2, §7.7, §10.4): publishedSiteModelsWhere ile tutarlı —
 * INFECTED/ERROR/PENDING veya moderasyonu bekleyen ses kaydı published=true
 * olsa bile public API'de DÖNMEZ. Bağlı bir site varsa o site da published
 * ve soft-delete edilmemiş olmalıdır.
 */
export function publishedAudiosWhere(
  extra?: Prisma.AudioWhereInput,
): Prisma.AudioWhereInput {
  const existingAnd = extra?.AND
    ? Array.isArray(extra.AND)
      ? extra.AND
      : [extra.AND]
    : [];
  return {
    ...(extra ?? {}),
    published: true,
    malwareScanStatus: 'CLEAN',
    moderationStatus: 'APPROVED',
    fileChecksum: { not: null },
    city: publishedCityWhere(),
    AND: [
      ...existingAnd,
      {
        OR: [
          { siteId: null },
          { site: { ...publishedScope(), city: publishedCityWhere() } },
        ],
      },
    ],
  };
}

/**
 * Public SiteModel where (spec §7.2, §7.5: publish için
 * moderationStatus=APPROVED ve malwareScanStatus=CLEAN ZORUNLU —
 * upload-media-security publish-gate politikası; burada savunma derinliği
 * olarak sorgu katmanında da uygulanır).
 *
 * Faz 5 genişletmesi (public-web talebi, kanonik dosyada — kopya YOK):
 * üst Site published + soft-delete edilmemiş ve üst City published olmalı.
 */
export function publishedSiteModelsWhere(
  siteId: string | undefined,
  extra?: Prisma.SiteModelWhereInput,
): Prisma.SiteModelWhereInput {
  return {
    ...(extra ?? {}),
    published: true,
    malwareScanStatus: 'CLEAN',
    moderationStatus: 'APPROVED',
    modelFileChecksum: { not: null },
    siteId,
    site: { ...publishedScope(), city: publishedCityWhere() },
  };
}

/** City-scoped public PhotoPoint where (spec §5.4; Faz 5 genişletmesi). */
export function publishedPhotoPointsWhere(
  cityId: string | undefined,
  extra?: Prisma.PhotoPointWhereInput,
): Prisma.PhotoPointWhereInput {
  return {
    ...(extra ?? {}),
    published: true,
    cityId,
    city: publishedCityWhere(),
  };
}
