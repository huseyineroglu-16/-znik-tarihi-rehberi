import { prisma } from '@/lib/db/prisma';
import {
  publishedAudiosWhere,
  publishedCityWhere,
  publishedMapModelsWhere,
  publishedSiteModelsWhere,
} from '@/lib/db/published';
import { isValidStorageKey, getUploadStorage } from './storage';

/**
 * Canonical public-key authorization lookup for the local media route.
 * A storage object is eligible only when its DB URL is the public URL of a
 * currently published, approved and clean record. No route-local where
 * clauses are allowed to replace this helper.
 */
export async function hasPublishedPublicMediaKey(key: string): Promise<boolean> {
  if (!isValidStorageKey(key)) return false;

  let canonicalUrl: string;
  try {
    canonicalUrl = getUploadStorage().publicUrlForKey(key);
  } catch {
    return false;
  }

  const urls = Array.from(new Set([canonicalUrl, `/media/public/${key}`]));
  const [siteModel, mapModel, audio, siteCategory] = await Promise.all([
    prisma.siteModel.findFirst({
      where: publishedSiteModelsWhere(undefined, { OR: urls.map((url) => ({ glbUrl: url })) }),
      select: { id: true },
    }),
    prisma.mapModel3D.findFirst({
      where: publishedMapModelsWhere(undefined, { OR: urls.map((url) => ({ glbUrl: url })) }),
      select: { id: true },
    }),
    prisma.audio.findFirst({
      where: publishedAudiosWhere({ OR: urls.map((url) => ({ url })) }),
      select: { id: true },
    }),
    prisma.siteCategory.findFirst({
      where: {
        city: publishedCityWhere(),
        OR: urls.map((url) => ({ customIconUrl: url })),
      },
      select: { id: true },
    }),
  ]);

  if (siteModel || mapModel || audio || siteCategory) return true;

  // low-poly and poster fields are also public objects. Keep the lookup in
  // this one helper so every local public asset gets the same DB gate.
  const [siteSecondary, mapSecondary] = await Promise.all([
    prisma.siteModel.findFirst({
      where: publishedSiteModelsWhere(undefined, {
        OR: urls.flatMap((url) => [{ lowGlbUrl: url }, { posterUrl: url }]),
      }),
      select: { id: true },
    }),
    prisma.mapModel3D.findFirst({
      where: publishedMapModelsWhere(undefined, {
        OR: urls.flatMap((url) => [{ lowGlbUrl: url }, { posterUrl: url }]),
      }),
      select: { id: true },
    }),
  ]);

  return Boolean(siteSecondary || mapSecondary);
}
