/**
 * Önizleme fitBounds kararı — saf durum makinesi (map-3d-pwa; spec §8.3
 * rota önizleme: harita TÜM ROTAYI gösterir).
 *
 * Amaç: rota önizlemesi hazır olduğunda haritanın rota bbox'ına
 * fitBounds ile yaklaşması — harita örneği başına BİR kez. Sonraki
 * prop değişimleri (ör. "Durdur" sonrası fitBounds prop'unun yerinde
 * kalması, navigasyon sırasında planın reroute ile değişmesi) YENİ
 * fitBounds tetiklemez: kamera kullanıcı kontrolünde / konum flyTo
 * akışında kalır (user-location-focus ile çelişmez — fitBounds ÖNCE,
 * ilk konum flyTo'su SONRA).
 *
 * Davranış:
 *  - Silahlı + harita hazır + bbox mevcut → tek seferlik uç (consume).
 *  - bbox yoksa (plan henüz yüklenmedi) silah TÜKETİLMEZ; plan gelince
 *    uçuş gerçekleşir.
 *  - Yeniden silahlanma YALNIZCA harita örneği yeniden kurulduğunda
 *    (mapEpoch değişimi — citySlug değişimi vb.) olur; "Durdur" veya
 *    navigasyon geçişleri yeniden silahlamaz.
 *
 * DOM'a bağımlı değildir (node ortamında test edilebilir; MapView
 * efekti bu karar makinesini çağırır — vitest environment: 'node').
 */
export interface FitBoundsOnce {
  /**
   * Harita örneği epoch'u değiştiğinde çağrılır (handle yeniden
   * kuruldu). Yeni örnek → silah yeniden kurulur (yeni harita da rota
   * bbox'ını bir kez gösterir).
   */
  onMapInstanceChange(instanceEpoch: number): void;
  /**
   * fitBounds uygulama kararı. true dönerse çağıran YALNIZCA bu kez
   * handle.fitBounds(bbox) uygulamalıdır.
   */
  consume(bbox: unknown, ready: boolean): boolean;
}

export function createFitBoundsOnce(): FitBoundsOnce {
  let armed = true;
  let epoch = -1;
  return {
    onMapInstanceChange(instanceEpoch: number): void {
      if (instanceEpoch !== epoch) {
        epoch = instanceEpoch;
        armed = true;
      }
    },
    consume(bbox: unknown, ready: boolean): boolean {
      if (!ready || bbox === null || bbox === undefined || !armed) {
        return false;
      }
      armed = false;
      return true;
    },
  };
}
