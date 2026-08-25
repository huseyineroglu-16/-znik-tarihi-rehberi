/**
 * Medya tip haritası + storage anahtarı yardımcıları (spec §7.5/§7.6/§7.7,
 * §10.4 publish-gate akışı).
 *
 * Sahiplik: upload-media-security uygulaması (backend-api). Publish/
 * unpublish endpoint'lerinin (src/app/api/admin/media/[type]/[id]/...) TEK
 * paylaşılan tip bilgisi kaynağıdır — tip whitelist'i burada merkezileşir,
 * route'larda yerel kopya YARATILMAZ.
 */

import { isValidStorageKey } from './storage';
import { getUploadLimits } from './config';

/** Publish/unpublish endpoint'inin kabul ettiği medya tipleri (whitelist). */
export const MEDIA_TYPES = ['site_model', 'map_model', 'audio'] as const;

export type MediaType = (typeof MEDIA_TYPES)[number];

export function isMediaType(value: unknown): value is MediaType {
  return typeof value === 'string' && (MEDIA_TYPES as readonly string[]).includes(value);
}

export interface MediaTypeInfo {
  /** Kanonik audit entityType değeri (AUDIT_ACTIONS ile birlikte kullanılır). */
  entityType: 'site_model' | 'map_model' | 'audio';
  /** Kayıtta storage URL'si tutulan alan ADLARI (quarantine:// veya public). */
  urlFields: readonly ('glbUrl' | 'lowGlbUrl' | 'posterUrl' | 'url')[];
}

/** Tip → alan haritası. URL alanları publish'de public, unpublish'de
 *  quarantine referansına döner (public API'de CDN URL'i kalmaz). */
const MEDIA_TYPE_INFO: Record<MediaType, MediaTypeInfo> = {
  site_model: {
    entityType: 'site_model',
    urlFields: ['glbUrl', 'lowGlbUrl', 'posterUrl'],
  },
  map_model: {
    entityType: 'map_model',
    urlFields: ['glbUrl', 'lowGlbUrl', 'posterUrl'],
  },
  audio: {
    entityType: 'audio',
    urlFields: ['url'],
  },
};

export function getMediaTypeInfo(type: MediaType): MediaTypeInfo {
  return MEDIA_TYPE_INFO[type];
}

// ─────────────────────────── Anahtar ↔ contentType ───────────────────────────

let extensionMimeCache: Record<string, string> | null = null;

/** Tüm türlerin uzantı → MIME eşlemesini birleştirir (tek kaynak: config). */
function getExtensionMimeMap(): Record<string, string> {
  if (!extensionMimeCache) {
    const limits = getUploadLimits();
    extensionMimeCache = {
      ...limits.image.extensionMime,
      ...limits.audio.extensionMime,
      ...limits.model.extensionMime,
    };
  }
  return extensionMimeCache;
}

/**
 * Storage anahtarından (…/uuid.ext) promote edilecek contentType'ı çözer.
 * Bilinmeyen uzantı → null (fail-closed: promote EDİLMEZ).
 */
export function contentTypeForStorageKey(key: string): string | null {
  const dot = key.lastIndexOf('.');
  if (dot <= 0) return null;
  return getExtensionMimeMap()[key.slice(dot + 1).toLowerCase()] ?? null;
}

// ─────────────────────────── Public URL → anahtar ───────────────────────────

/**
 * Public URL'den storage anahtarını çıkarır.
 * İki biçim tanınır: CDN sunumu `/media/<key>` ve dev same-origin fallback'i
 * `/media/public/<key>` (storage.ts publicUrlForKey dev dalı).
 * Unpublish'de URL alanını quarantine referansına geri çevirmek için
 * kullanılır. Biçim doğrulaması isValidStorageKey ile yapılır (path
 * traversal yüzeyi yok). Çıkarılamazsa null — çağıran alanı OLDUĞU GİBİ
 * bırakır (public görünürlüğü zaten published=false filtresi kapatır).
 */
export function extractKeyFromPublicUrl(url: string): string | null {
  const match = /\/media\/(?:public\/)?([0-9]{4}\/[0-9a-zA-Z._-]+)$/.exec(url);
  if (!match) return null;
  const key = match[1]!;
  return isValidStorageKey(key) ? key : null;
}
