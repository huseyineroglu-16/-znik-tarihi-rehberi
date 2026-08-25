import type { StorageProvider } from '@/lib/providers/types';

/**
 * Anonim kimlik (anonymousId) yardımcısı (spec §7.11, §16.3–16.4).
 *
 * Sahiplik: map-3d-pwa. UUID v4 — crypto.randomUUID (secure context);
 * güvenli olmayan bağlamda crypto.getRandomValues ile eşdeğer üretim.
 * localStorage'da YALNIZCA bu düşük hassasiyetli pseudonymous kimlik
 * saklanır (spec §14.4 — secret/token YOK).
 */

const ANONYMOUS_ID_KEY = 'anonymousId';
const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function randomUuidFallback(): string {
  // RFC 4122 v4: crypto.getRandomValues tabanlı (randomUUID yoksa).
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function generateAnonymousId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return randomUuidFallback();
}

/**
 * Mevcut anonymousId'yi döndürür; yoksa ÜRETİP saklar. Saklanan değer
 * bozuksa (UUID değilse) yeniden üretilir (§14.4 depolanan JSON validate).
 */
export async function getOrCreateAnonymousId(
  storage: StorageProvider,
): Promise<string> {
  const existing = await storage.getJson(ANONYMOUS_ID_KEY);
  if (typeof existing === 'string' && UUID_V4_PATTERN.test(existing)) {
    return existing;
  }
  const fresh = generateAnonymousId();
  await storage.setJson(ANONYMOUS_ID_KEY, fresh);
  return fresh;
}
