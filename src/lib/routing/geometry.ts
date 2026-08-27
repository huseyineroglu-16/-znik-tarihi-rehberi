/**
 * Nokta→segment/polyline en kısa mesafe — saf fonksiyonlar (spec §8.3 rota
 * takibi / sapma algılama çekirdeği).
 *
 * Sahiplik: map-3d-pwa (routing çekirdeğinin saf geometri parçası).
 * Harici bağımlılık YOK; tarayıcı/Node API'si YOK — aynı kod server ve
 * client tarafından yeniden kullanılır (AGENTS.md §4 tek kanonik
 * implementasyon). Nokta-nokta mesafe için kanonik `haversineMeters`
 * (optimize.ts) mevcuttur; buradaki fonksiyonlar NOKTA-SEGMENT mesafesidir
 * (kopya primitive değil, tamamlayıcı geometri çekirdeği).
 *
 * Yaklaşım: equirectangular yerel izdüşüm (segment ortalama enleminde
 * cos düzeltmesi). Şehir ölçeğinde (≤ birkaç km segmentler) hata ihmal
 * edilebilir düzeydedir; basitlik ve determinizm bilinçli tercih.
 *
 * Fail-closed sözleşme (BELGELENMİŞ):
 *  - Degenerate segment (a === b) → nokta-nokta izdüşüm mesafesi (hata YOK).
 *  - `fromSegmentIndex` sınır aşımı → aralığa kırpılır (clamp).
 */

import type { LatLng } from '@/lib/providers/types';

/** optimize.ts haversine ile aynı yerel yarıçap (tutarlılık). */
const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (deg: number): number => (deg * Math.PI) / 180;

/** Yerel equirectangular izdüşüm: (lat,lng) → (x,y) metre (refLat cos düzeltmeli). */
function project(p: LatLng, refLatRad: number): { x: number; y: number } {
  return {
    x: EARTH_RADIUS_M * toRad(p.lng) * Math.cos(refLatRad),
    y: EARTH_RADIUS_M * toRad(p.lat),
  };
}

/**
 * Nokta-segment en kısa mesafe (metre).
 * Segment yerel equirectangular düzleme izdüşürülür; klasik
 * clamp'li nokta-doğru izdüşümü uygulanır.
 */
export function pointToSegmentMeters(p: LatLng, a: LatLng, b: LatLng): number {
  // Degenerate segment: iki uç aynı → nokta-nokta mesafe
  if (a.lat === b.lat && a.lng === b.lng) {
    const pa = project(p, toRad(a.lat));
    const aa = project(a, toRad(a.lat));
    return Math.hypot(pa.x - aa.x, pa.y - aa.y);
  }

  const refLatRad = toRad((a.lat + b.lat) / 2);
  const pp = project(p, refLatRad);
  const pa = project(a, refLatRad);
  const pb = project(b, refLatRad);

  const dx = pb.x - pa.x;
  const dy = pb.y - pa.y;
  const lenSq = dx * dx + dy * dy;
  // Aday noktanın segment üzerindeki parametrik konumu [0,1]'e kırpılır
  const t = lenSq === 0 ? 0 : ((pp.x - pa.x) * dx + (pp.y - pa.y) * dy) / lenSq;
  const clamped = Math.min(1, Math.max(0, t));
  const cx = pa.x + clamped * dx;
  const cy = pa.y + clamped * dy;
  return Math.hypot(pp.x - cx, pp.y - cy);
}

export interface PolylineDistanceResult {
  /** En yakın segmente en kısa mesafe (metre). */
  readonly distanceMeters: number;
  /**
   * En yakın segmentin başlangıç vertex index'i (0..n-2).
   * `fromSegmentIndex`'ten önceki segmentler TARANMAZ (monoton ilerleme).
   */
  readonly segmentIndex: number;
}

/**
 * Nokta-polyline en kısa mesafe (metre).
 *
 * Tarama `fromSegmentIndex` segmentinden başlar (varsayılan 0) — büyük
 * rotalarda çağıran önceki sonuçtaki `segmentIndex`'i geçirerek basit
 * ileri-yönlü ilerletme kullanır (geriye dönüş YOK; monoton varsayım).
 * Boş/tek noktalı polyline → distanceMeters: Infinity, segmentIndex: 0
 * (çağıran katman geçersiz geometriyi reddetmekle yükümlüdür — bu çekirdek
 * sessizce veri UYDURMAZ).
 */
export function pointToPolylineMeters(
  p: LatLng,
  polyline: readonly LatLng[],
  fromSegmentIndex = 0,
): PolylineDistanceResult {
  if (polyline.length < 2) {
    return { distanceMeters: Number.POSITIVE_INFINITY, segmentIndex: 0 };
  }
  const start = Math.min(
    Math.max(0, Math.trunc(fromSegmentIndex)),
    polyline.length - 2,
  );
  let best = Number.POSITIVE_INFINITY;
  let bestIndex = start;
  for (let i = start; i < polyline.length - 1; i++) {
    const d = pointToSegmentMeters(p, polyline[i] as LatLng, polyline[i + 1] as LatLng);
    if (d < best) {
      best = d;
      bestIndex = i;
    }
  }
  return { distanceMeters: best, segmentIndex: bestIndex };
}
