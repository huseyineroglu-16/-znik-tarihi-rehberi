import {
  findPublishedCityBySlug,
  hasAllowedPublicModelUrls,
  listPublishedMapModels,
  listPublishedPhotoPoints,
  listPublishedPlaces,
  listPublishedSites,
} from '@/lib/api/public-queries';
import { resolveTranslation } from '@/lib/i18n/translations';
import { isAllowedCdnUrl } from '@/lib/seo/cdn-assets';
import { isValidSha256Checksum } from '@/lib/upload/checksum';
import { PLACE_CATEGORY_WHITELIST } from '@/components/PlaceListView';
import { CATEGORY_ICON_IDS } from '@/lib/providers/category-icons';
import { prisma } from '@/lib/db/prisma';
import type {
  LanguageCode,
  MapMarkerData,
  MapModelPlacement,
  MarkerIconId,
} from '@/lib/providers/types';

/**
 * Şehir haritası veri yükleyici (spec §11.2; map-3d-pwa sahipliği).
 *
 * public-web sayfaları bu yardımcıyı await eder ve sonucu MapSlot'a prop
 * olarak geçirir (sayfa kabuğu veri akışını sahiplenir; marker/model
 * DÖNÜŞTÜRME mantığı map-3d-pwa'da kalır).
 *
 * Güvenlik:
 *  - Tüm sorgular kanonik published*Where üzerinden (draft sızma yok).
 *  - Marker metadata'sı yalnız primitif (targetPath internal path).
 *  - GLB URL'leri CDN allowlist filtresinden (adapter ikinci katmandır).
 */

export interface CityMapData {
  readonly markers: readonly MapMarkerData[];
  readonly models: readonly MapModelPlacement[];
}

const CAFE_CATEGORIES = new Set(PLACE_CATEGORY_WHITELIST.break);
const RESTAURANT_CATEGORIES = new Set(PLACE_CATEGORY_WHITELIST.food);

/**
 * Place kategorisini kapalı marker ikon union'ına çevirir.
 * Kategori dış girdidir; whitelist dışında kalan yerler tarihi yapı
 * ikonuna güvenli varsayılan olarak düşer.
 */
export function markerIconForPlaceCategory(category: string): MarkerIconId {
  if (CAFE_CATEGORIES.has(category)) return 'cafe';
  if (RESTAURANT_CATEGORIES.has(category)) return 'restaurant';
  return 'site';
}

export interface CategoryIconInfo {
  iconId: MarkerIconId;
  iconUrl?: string;
  iconChecksum?: string;
}

async function getCategoryIconMap(cityId: string): Promise<Map<string, CategoryIconInfo>> {
  try {
    const categories = await prisma.siteCategory.findMany({
      where: { cityId },
      select: { slug: true, icon: true, customIconUrl: true, customIconChecksum: true, updatedAt: true },
    });
    const map = new Map<string, CategoryIconInfo>();
    for (const c of categories) {
      if ((CATEGORY_ICON_IDS as readonly string[]).includes(c.icon)) {
        const iconUrl = c.customIconUrl ? `${c.customIconUrl}?v=${c.updatedAt.getTime()}` : undefined;
        map.set(c.slug, { iconId: c.icon as MarkerIconId, iconUrl, iconChecksum: c.customIconChecksum ?? undefined });
      }
    }
    return map;
  } catch { return new Map(); }
}

export async function getCityMapData(
  citySlug: string,
  lang: LanguageCode,
): Promise<CityMapData> {
  const city = await findPublishedCityBySlug(citySlug);
  if (!city) return { markers: [], models: [] };

  const categoryIconMap = city ? await getCategoryIconMap(city.id) : new Map();

  const [sitesResult, placesResult, photoPointsResult, mapModelsResult] =
    await Promise.all([
      listPublishedSites(city.id).catch(() => []),
      listPublishedPlaces(city.id).catch(() => []),
      listPublishedPhotoPoints(city.id).catch(() => []),
      listPublishedMapModels(city.id).catch(() => []),
    ]);
  // Savunma derinliği: beklenmedik boş sonuç (ör. kısmi test/altyapı hatası)
  // haritayı çökertmez — boş liste ile devam (fail-safe).
  const sites = sitesResult ?? [];
  const places = placesResult ?? [];
  const photoPoints = photoPointsResult ?? [];
  const mapModels = mapModelsResult ?? [];

  const markers: MapMarkerData[] = [
    ...sites.map((site) => {
      const iconInfo = categoryIconMap.get(site.category);
      return {
        id: `site:${site.slug}`,
        position: { lat: site.lat, lng: site.lng },
        title: resolveTranslation(site.name, lang) || site.slug,
        kind: 'site' as const,
        icon: iconInfo?.iconId ?? 'site' as const,
        iconUrl: iconInfo?.iconUrl,
        iconChecksum: iconInfo?.iconChecksum,
        metadata: { targetPath: `/${citySlug}/eser/${site.slug}` },
      };
    }),
    ...places.map((place) => ({
      id: `place:${place.slug}`,
      position: { lat: place.lat, lng: place.lng },
      title: resolveTranslation(place.name, lang) || place.slug,
      kind: 'place' as const,
      icon: markerIconForPlaceCategory(place.category),
      metadata: {
        targetPath: RESTAURANT_CATEGORIES.has(place.category)
          ? `/${citySlug}/yemek`
          : CAFE_CATEGORIES.has(place.category)
            ? `/${citySlug}/mola`
            : `/${citySlug}/kesfet`,
      },
    })),
    ...photoPoints.map((point, index) => ({
      id: `photo:${index}`,
      position: { lat: point.lat, lng: point.lng },
      title: resolveTranslation(point.name, lang) || 'Fotoğraf noktası',
      kind: 'photo_point' as const,
      icon: 'photo_point' as const,
      metadata: {},
    })),
  ];

  const models: MapModelPlacement[] = mapModels
    .filter(
      (model) =>
        hasAllowedPublicModelUrls(model) && isValidSha256Checksum(model.fileChecksum),
    )
    .map((model) => ({
      id: model.id,
      position: { lat: model.lat, lng: model.lng },
      glbUrl: model.glbUrl as `https://${string}`,
      fileChecksum: model.fileChecksum,
      posterUrl: model.posterUrl as `https://${string}`,
      posterFileChecksum: model.posterFileChecksum,
      ...(model.lowGlbUrl && isAllowedCdnUrl(model.lowGlbUrl)
        ? { lowGlbUrl: model.lowGlbUrl as `https://${string}` }
        : {}),
      ...(model.lowGlbUrl && model.lowModelFileChecksum
        ? { lowModelFileChecksum: model.lowModelFileChecksum }
        : {}),
      rotation: { x: model.rotationX, y: model.rotationY, z: model.rotationZ },
      scale: model.scale,
      altitudeOffset: model.altitudeOffset,
      minZoom: model.minZoom,
      maxZoom: model.maxZoom,
      // Panel/rozet UI etiketleri (yalnızca textContent ile render edilir).
      title: resolveTranslation(model.name, lang) || '3D',
      category: model.category,
    }));

  return { markers, models };
}
