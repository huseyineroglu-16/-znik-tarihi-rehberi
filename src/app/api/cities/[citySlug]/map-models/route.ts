import type { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/api-security/safeError';
import {
  validateBbox,
  validateCitySlug,
  validateZoom,
} from '@/lib/api-security/validate';
import { withApiHandler } from '@/lib/api-security/withApiHandler';
import { isValidSha256Checksum } from '@/lib/upload/checksum';
import {
  findPublishedCityBySlug,
  hasAllowedPublicModelUrls,
} from '@/lib/api/public-queries';
import { publishedMapModelsWhere } from '@/lib/db/published';
import { prisma } from '@/lib/db/prisma';

/**
 * GET /api/cities/{citySlug}/map-models (spec §8.3) — harita 3D modelleri.
 *
 * Güvenlik: published + APPROVED + CLEAN (model), published şehir;
 * zoom/bbox validation; yalnızca render için gerekli alanlar (internal id,
 * moderation/scan alanları DÖNMEZ).
 */

export const GET = withApiHandler<{ citySlug: string }>(
  { rateLimit: 'publicRead', methods: ['GET'] },
  async ({ params, searchParams }) => {
    const citySlug = validateCitySlug(params.citySlug);

    const city = await findPublishedCityBySlug(citySlug);
    if (!city) {
      throw new ApiError('NOT_FOUND', 'Şehir bulunamadı.');
    }

    let extra: Prisma.MapModel3DWhereInput | undefined;
    if (searchParams.has('bbox')) {
      const bbox = validateBbox(searchParams.get('bbox'));
      extra = {
        lat: { gte: bbox.south, lte: bbox.north },
        lng: { gte: bbox.west, lte: bbox.east },
      };
    }
    if (searchParams.has('zoom')) {
      const zoom = validateZoom(searchParams.get('zoom'));
      extra = {
        ...(extra ?? {}),
        minZoom: { lte: zoom },
        maxZoom: { gte: zoom },
      };
    }

    const models = await prisma.mapModel3D.findMany({
      where: publishedMapModelsWhere(city.id, extra),
      select: {
        name: true,
        description: true,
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
         fileChecksum: true,
         modelFileChecksum: true,
         lowModelFileChecksum: true,
         posterFileChecksum: true,
         posterUrl: true,
        thumbnail: true,
      },
      orderBy: { name: 'asc' },
    });

    return Response.json({
      models: models
        .filter((model) =>
          isValidSha256Checksum(model.modelFileChecksum ?? model.fileChecksum) &&
          hasAllowedPublicModelUrls(model),
        )
        .map((model) => ({
          name: model.name,
          ...(model.description ? { description: model.description } : {}),
          category: model.category,
          lat: model.lat,
          lng: model.lng,
          rotation: {
            x: model.rotationX,
            y: model.rotationY,
            z: model.rotationZ,
          },
          scale: model.scale,
          altitudeOffset: model.altitudeOffset,
          minZoom: model.minZoom,
          maxZoom: model.maxZoom,
          glbUrl: model.glbUrl,
           ...(model.lowGlbUrl && isValidSha256Checksum(model.lowModelFileChecksum)
             ? { lowGlbUrl: model.lowGlbUrl }
             : {}),
           fileChecksum: model.modelFileChecksum ?? model.fileChecksum,
           posterUrl: model.posterUrl,
           ...(model.lowGlbUrl && isValidSha256Checksum(model.lowModelFileChecksum)
             ? { lowModelFileChecksum: model.lowModelFileChecksum }
             : {}),
           ...(isValidSha256Checksum(model.posterFileChecksum)
             ? { posterFileChecksum: model.posterFileChecksum }
             : {}),
          ...(model.thumbnail ? { thumbnail: model.thumbnail } : {}),
        })),
    });
  },
);
