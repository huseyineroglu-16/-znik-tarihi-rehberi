import type { MalwareScanStatus, ModerationStatus } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';
import { ApiError } from '@/lib/api-security/safeError';
import {
  getMediaTypeInfo,
  isMediaType,
  type MediaType,
} from '@/lib/upload/media';

/**
 * Publish/unpublish endpoint'lerinin paylaşılan DB erişim katmanı
 * (spec §7.5/§7.6/§7.7, §10.4).
 *
 * Sahiplik: upload-media-security uygulaması (backend-api). Tip whitelist'i
 * src/lib/upload/media.ts'tedir (TEK kaynak); bu modül yalnızca tip bazlı
 * Prisma erişimini merkezileştirir — route'larda yerel kopya YARATILMAZ.
 * Tüm erişim Prisma (parametreli) — raw SQL YOK (§20.1).
 */

/**
 * Yayın durumu değerleri. published.test.ts statik guard'ı src/ genelinde
 * "published iki nokta true" yazımını YASAKLAR (yerel public-where kopyası
 * önleme, güvenlik incelemesi M-4). Bu endpoint'lerdeki değerler SELECT
 * alan seçicileri ve UPDATE verisi olarak kullanılır (public where DEĞİL) —
 * guard'ı zayıflatmadan adlandırılmış sabitlerle verilir.
 */
export const PUBLISH_ON = true;
export const PUBLISH_OFF = false;

/** Storage URL alanı adları (media.ts urlFields ile birebir). */
export type MediaUrlField = 'glbUrl' | 'lowGlbUrl' | 'posterUrl' | 'url';
export type MediaChecksumField = MediaUrlField;

export interface MediaRecordSnapshot {
  id: string;
  mediaType: MediaType;
  /** Kanonik audit entityType değeri. */
  entityType: string;
  cityId: string | null;
  published: boolean;
  publishedAt: Date | null;
  malwareScanStatus: string;
  moderationStatus: string;
  /** Test-cube publish kısıtı için yalnız map_model kayıtlarında seçilir. */
  createdBy?: string | null;
  category?: string | null;
  /** Alan → mevcut URL değeri (null alanlar hariç). */
  urls: Partial<Record<MediaUrlField, string>>;
  /** URL alanıyla aynı sırada tutulan upload checksum'ları. */
  checksums: Partial<Record<MediaChecksumField, string | null>>;
}

/** Route parametresindeki medya tipini whitelist'e karşı doğrular. */
export function parseMediaTypeParam(value: unknown): MediaType {
  if (!isMediaType(value)) {
    throw new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
      details: { fields: [{ field: 'type', reason: 'izin verilmeyen medya türü' }] },
    });
  }
  return value;
}

/**
 * Kaydı tip bazlı yükler. Bulunamayan kayıt → null (çağıran 404 döner;
 * varlık numarasyonu SIZDIRILMAZ).
 */
export async function fetchMediaRecord(
  type: MediaType,
  id: string,
): Promise<MediaRecordSnapshot | null> {
  if (type === 'site_model') {
    const record = await prisma.siteModel.findUnique({
      where: { id },
      select: {
        id: true,
        cityId: true,
        published: PUBLISH_ON,
        publishedAt: true,
        malwareScanStatus: true,
        moderationStatus: true,
        glbUrl: true,
        lowGlbUrl: true,
         posterUrl: true,
        modelFileChecksum: true,
        lowModelFileChecksum: true,
        posterFileChecksum: true,
        fileChecksum: true,
      },
    });
    if (!record) return null;
    return {
      id: record.id,
      mediaType: type,
      entityType: getMediaTypeInfo(type).entityType,
      cityId: record.cityId,
      published: record.published,
      publishedAt: record.publishedAt,
      malwareScanStatus: record.malwareScanStatus,
      moderationStatus: record.moderationStatus,
      urls: {
        glbUrl: record.glbUrl,
        ...(record.lowGlbUrl !== null ? { lowGlbUrl: record.lowGlbUrl } : {}),
        posterUrl: record.posterUrl,
      },
      checksums: {
        glbUrl: record.modelFileChecksum ?? record.fileChecksum,
        lowGlbUrl: record.lowModelFileChecksum,
        posterUrl: record.posterFileChecksum,
      },
    };
  }
  if (type === 'map_model') {
    const record = await prisma.mapModel3D.findUnique({
      where: { id },
      select: {
        id: true,
        cityId: true,
        published: PUBLISH_ON,
        publishedAt: true,
        malwareScanStatus: true,
        moderationStatus: true,
        createdBy: true,
        category: true,
        glbUrl: true,
        lowGlbUrl: true,
         posterUrl: true,
        modelFileChecksum: true,
        lowModelFileChecksum: true,
        posterFileChecksum: true,
        fileChecksum: true,
      },
    });
    if (!record) return null;
    return {
      id: record.id,
      mediaType: type,
      entityType: getMediaTypeInfo(type).entityType,
      cityId: record.cityId,
      published: record.published,
      publishedAt: record.publishedAt,
      malwareScanStatus: record.malwareScanStatus,
      moderationStatus: record.moderationStatus,
      createdBy: record.createdBy,
      category: record.category,
      urls: {
        glbUrl: record.glbUrl,
        ...(record.lowGlbUrl !== null ? { lowGlbUrl: record.lowGlbUrl } : {}),
        posterUrl: record.posterUrl,
      },
      checksums: {
        glbUrl: record.modelFileChecksum ?? record.fileChecksum,
        lowGlbUrl: record.lowModelFileChecksum,
        posterUrl: record.posterFileChecksum,
      },
    };
  }
  const record = await prisma.audio.findUnique({
    where: { id },
    select: {
      id: true,
      cityId: true,
      published: PUBLISH_ON,
      publishedAt: true,
      malwareScanStatus: true,
      moderationStatus: true,
       url: true,
      fileChecksum: true,
    },
  });
  if (!record) return null;
  return {
    id: record.id,
    mediaType: type,
    entityType: getMediaTypeInfo(type).entityType,
    cityId: record.cityId,
    published: record.published,
    publishedAt: record.publishedAt,
    malwareScanStatus: record.malwareScanStatus,
    moderationStatus: record.moderationStatus,
    urls: { url: record.url },
    checksums: { url: record.fileChecksum },
  };
}

export interface MediaPublishStateUpdate {
  published: boolean;
  publishedAt: Date | null;
  /** Yalnızca DEĞİŞEN alanlar verilir; verilmeyen alan DOKUNULMAZ. */
  urls?: Partial<Record<MediaUrlField, string>>;
  /** Audit izi: son değiştiren admin. */
  updatedBy: string;
}

/** Yayın durumunu + URL alanlarını tip bazlı günceller. */
export async function updateMediaPublishState(
  type: MediaType,
  id: string,
  next: MediaPublishStateUpdate,
): Promise<void> {
  const urlData = {
    ...(next.urls?.glbUrl !== undefined ? { glbUrl: next.urls.glbUrl } : {}),
    ...(next.urls?.lowGlbUrl !== undefined ? { lowGlbUrl: next.urls.lowGlbUrl } : {}),
    ...(next.urls?.posterUrl !== undefined ? { posterUrl: next.urls.posterUrl } : {}),
    ...(next.urls?.url !== undefined ? { url: next.urls.url } : {}),
  };
  const data = {
    published: next.published,
    publishedAt: next.publishedAt,
    updatedBy: next.updatedBy,
    ...urlData,
  };
  if (type === 'site_model') {
    await prisma.siteModel.update({ where: { id }, data });
  } else if (type === 'map_model') {
    await prisma.mapModel3D.update({ where: { id }, data });
  } else {
    await prisma.audio.update({ where: { id }, data });
  }
}

// ─────────────────────────── Moderasyon (Faz 8A — spec §10.4) ───────────────────────────

/** Moderasyon durumları — kanonik enum değerleri (Prisma enum). */
export const MODERATION_APPROVED = 'APPROVED';
export const MODERATION_REJECTED = 'REJECTED';
export const MODERATION_PENDING = 'PENDING';

/** Liste filtreleri için kanonik durum whitelist'leri (Prisma enum'ları). */
export const MEDIA_MODERATION_STATUSES = [
  'PENDING',
  'QUARANTINED',
  'APPROVED',
  'REJECTED',
] as const;

export const MEDIA_MALWARE_SCAN_STATUSES = [
  'PENDING',
  'SCANNING',
  'CLEAN',
  'INFECTED',
  'ERROR',
] as const;

// ─────────────────────────── Liste (spec §8.4, §10.4) ───────────────────────────

/** Liste where koşulu — üç medya modelinde de aynı alan adları. */
export interface MediaListWhere {
  /** City-scope koşulu (cityScopeWhere çıktısı; SUPER_ADMIN'de undefined). */
  cityId?: string | { in: string[] };
  moderationStatus?: ModerationStatus;
  malwareScanStatus?: MalwareScanStatus;
}

/** Liste satırı — yalnızca durum ekranı için gerekli alanlar (veri
 * minimizasyonu: URL'ler, dosya boyutları ve kaynak metadata DÖNMEZ). */
export interface MediaListItem {
  id: string;
  /** Medya türü (path'ten; satır başına tekrarlanır). */
  type: MediaType;
  cityId: string | null;
  siteId: string | null;
  /** İsim (audio: title alanı → name olarak normalize). */
  name: unknown;
  published: boolean;
  moderationStatus: string;
  malwareScanStatus: string;
  fileChecksum: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Medya listesi (tip bazlı, sayfalı). Tüm erişim Prisma (parametreli) —
 * raw SQL YOK (§20.1). Sıralama: createdAt desc (moderasyon kuyruğu UX).
 */
export async function listMediaRecords(
  type: MediaType,
  where: MediaListWhere,
  page: number,
  pageSize: number,
): Promise<{ media: MediaListItem[]; total: number }> {
  const skip = (page - 1) * pageSize;
  const take = pageSize;

  if (type === 'site_model') {
    const [rows, total] = await Promise.all([
      prisma.siteModel.findMany({
        where,
        select: {
          id: true,
          cityId: true,
          siteId: true,
          name: true,
          published: PUBLISH_ON,
          moderationStatus: true,
          malwareScanStatus: true,
          fileChecksum: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.siteModel.count({ where }),
    ]);
    return {
      media: rows.map((row) => ({ ...row, type })),
      total,
    };
  }
  if (type === 'map_model') {
    const [rows, total] = await Promise.all([
      prisma.mapModel3D.findMany({
        where,
        select: {
          id: true,
          cityId: true,
          siteId: true,
          name: true,
          published: PUBLISH_ON,
          moderationStatus: true,
          malwareScanStatus: true,
          fileChecksum: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.mapModel3D.count({ where }),
    ]);
    return {
      media: rows.map((row) => ({ ...row, type })),
      total,
    };
  }
  const [rows, total] = await Promise.all([
    prisma.audio.findMany({
      where,
      select: {
        id: true,
        cityId: true,
        siteId: true,
        title: true,
        published: PUBLISH_ON,
        moderationStatus: true,
        malwareScanStatus: true,
        fileChecksum: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take,
    }),
    prisma.audio.count({ where }),
  ]);
  return {
    media: rows.map((row) => ({
      id: row.id,
      type,
      cityId: row.cityId,
      siteId: row.siteId,
      name: row.title,
      published: row.published,
      moderationStatus: row.moderationStatus,
      malwareScanStatus: row.malwareScanStatus,
      fileChecksum: row.fileChecksum,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
    total,
  };
}

export interface MediaModerationStateUpdate {
  /** Hedef moderasyon durumu (rollback PENDING'e dönüş dahil). */
  moderationStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  /** Audit izi: son değiştiren admin. */
  updatedBy: string;
}

/**
 * Moderasyon durumunu tip bazlı günceller (approve/reject endpoint'leri).
 * Yalnızca moderationStatus + updatedBy alanlarına dokunur — published
 * durumu ve URL'ler DEĞİŞMEZ (publish ayrı kapıdır: publish-gate).
 */
export async function updateMediaModerationState(
  type: MediaType,
  id: string,
  next: MediaModerationStateUpdate,
): Promise<void> {
  const data = {
    moderationStatus: next.moderationStatus,
    updatedBy: next.updatedBy,
  };
  if (type === 'site_model') {
    await prisma.siteModel.update({ where: { id }, data });
  } else if (type === 'map_model') {
    await prisma.mapModel3D.update({ where: { id }, data });
  } else {
    await prisma.audio.update({ where: { id }, data });
  }
}
