/**
 * Kullanıcı konumuna ilk odaklanma kararı — saf durum makinesi
 * (map-3d-pwa; spec §8.3 canlı navigasyon, Google Maps tarzı akış).
 *
 * Amaç: "Tura Başla" sonrası İLK konum düzeltmesinde haritanın kullanıcıya
 * flyTo ile yaklaşması — HER güncellemede DEĞİL, odak oturumu başına BİR
 * kez (~1Hz konum akışında sürekli kamera hareketi/erkengeli olmaz).
 *
 * Davranış:
 *  - Odak etkin değilken (preview / durduruldu / GPS reddi) yeniden
 *    silahlanır: durdur → "Devam et" akışında tekrar odaklanır.
 *  - Odak etkin + konum mevcut + silahlı → tek seferlik uç (consume).
 *  - Konum yoksa veya odak kapalıysa uçmaz; silah tüketilmez.
 *
 * DOM'a bağımlı değildir (node ortamında test edilebilir; MapView efekti
 * bu karar makinesini çağırır — vitest environment: 'node').
 */
export interface UserLocationFocus {
  /**
   * Odak etkinliği değiştiğinde çağrılır. Etkinlik KAPANDIĞINDA durum
   * yeniden silahlanır (bir sonraki etkinleşmede ilk düzeltmede tekrar
   * uçulur). Etkinleşme çağrısı durumu DEĞİŞTİRMEZ (zaten silahlıysa
   * silahlı kalır, tüketilmişse tüketilmiş kalır).
   */
  onFocusEnabledChange(enabled: boolean): void;
  /**
   * Bir konum gözlemi için uçuş kararı verir ve gerekirse silahı tüketir.
   * true dönerse çağıran YALNIZCA bu kez flyTo uygulamalıdır.
   */
  consume(enabled: boolean, hasLocation: boolean): boolean;
}

export function createUserLocationFocus(): UserLocationFocus {
  let armed = true;
  return {
    onFocusEnabledChange(enabled: boolean): void {
      if (!enabled) armed = true;
    },
    consume(enabled: boolean, hasLocation: boolean): boolean {
      if (!enabled || !hasLocation || !armed) return false;
      armed = false;
      return true;
    },
  };
}
