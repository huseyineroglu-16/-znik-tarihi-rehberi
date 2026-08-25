/**
 * Form UX doğrulamaları — admin-frontend (YALNIZCA istemci ön kontrolü).
 *
 * ⚠ GÜVENLİK NOTU: Bu kontroller SADECE erken geri bildirim (UX) içindir;
 * SUNUCU OTORİTESİ GEÇERLİDİR — her istek sunucuda kanonik doğrulamadan
 * geçer (api-security validate + upload/http parse* ailesi). Buradaki
 * bir "geçerli" sonucu sunucu kontrolünü DEĞİLTİRMEZ; atlanan bir kontrol
 * sunucuda yakalanır. (Kabul kriteri 6 — kod inceleme notu.)
 *
 * URL şeması kontrolü kanonik safeExternalHttpUrl'ı yeniden KULLANIR
 * (src/lib/seo/safe-external-url.ts — saf fonksiyon, client-safe;
 * ikinci bir scheme-whitelist YARATILMAZ, AGENTS.md §4).
 */

import { safeExternalHttpUrl } from '@/lib/seo/safe-external-url';

/** URL yalnızca http/https şemasıysa true (UX ön kontrol; sunucu bağlayıcıdır). */
export function isSafeHttpUrlForUx(value: string): boolean {
  if (value.length === 0) return true; // opsiyonel alan boş → geçerli
  return safeExternalHttpUrl(value) !== null;
}

/** URL alanı için UX uyarı metni (boşsa null). */
export function urlWarning(value: string): string | null {
  if (value.length === 0 || isSafeHttpUrlForUx(value)) return null;
  return 'Yalnızca http:// veya https:// ile başlayan adresler kabul edilir.';
}

/** Sponsorluk tarih aralığı (§5.4: "Sponsorluk tarihi geçmemelidir" — UX yansıması). */
export function sponsorshipDateWarning(startDate: string, endDate: string): string | null {
  if (startDate.length === 0 || endDate.length === 0) return null;
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return 'Geçerli tarihler girin.';
  }
  if (end < start) {
    return 'Bitiş tarihi başlangıçtan önce olamaz.';
  }
  return null;
}

/** Sponsorluk sınır değerleri — §7.9 CHECK kısıtlarının UX yansıması. */
export const SPONSORSHIP_LIMITS = {
  priorityMin: 0,
  priorityMax: 10,
  radiusMin: 1,
  radiusMax: 5000,
} as const;

export function sponsorshipBoundsWarning(priority: number, radiusMeters: number): string | null {
  if (
    !Number.isInteger(priority) ||
    priority < SPONSORSHIP_LIMITS.priorityMin ||
    priority > SPONSORSHIP_LIMITS.priorityMax
  ) {
    return `Öncelik ${SPONSORSHIP_LIMITS.priorityMin}–${SPONSORSHIP_LIMITS.priorityMax} aralığında tam sayı olmalıdır.`;
  }
  if (
    !Number.isFinite(radiusMeters) ||
    radiusMeters < SPONSORSHIP_LIMITS.radiusMin ||
    radiusMeters > SPONSORSHIP_LIMITS.radiusMax
  ) {
    return `Yarıçap ${SPONSORSHIP_LIMITS.radiusMin}–${SPONSORSHIP_LIMITS.radiusMax} metre aralığında olmalıdır.`;
  }
  return null;
}

/** WGS84 koordinat UX kontrolü (§8.5 lat/lng range — sunucu bağlayıcı). */
export function coordinateWarning(lat: string, lng: string): string | null {
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (Number.isNaN(latNum) || latNum < -90 || latNum > 90) {
    return 'Enlem -90 ile 90 aralığında olmalıdır.';
  }
  if (Number.isNaN(lngNum) || lngNum < -180 || lngNum > 180) {
    return 'Boylam -180 ile 180 aralığında olmalıdır.';
  }
  return null;
}

/** Slug UX kontrolü (§5.4: URL-safe; sunucuda slug validator bağlayıcı). */
export function slugWarning(value: string): string | null {
  if (value.length === 0) return null;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) {
    return 'Slug yalnızca küçük harf, rakam ve tire içerebilir (ör. yesil-cami).';
  }
  return null;
}
