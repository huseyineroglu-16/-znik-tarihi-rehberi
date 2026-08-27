import { describe, expect, it } from 'vitest';
import { createUserLocationFocus } from '@/components/map/user-location-focus';

/**
 * İlk konum düzeltmesinde tek seferlik flyTo kararı (map-3d-pwa; spec §8.3
 * Google Maps tarzı "Tura Başla" akışı). Kabul kriterleri: ilk düzeltmede
 * BİR kez uç, sonraki ~1Hz güncellemelerde uçma; odak kapanınca yeniden
 * silahlan (durdur → devam); odak kapalıyken veya konum yokken uçma
 * (GPS reddi → zoom YOK).
 */
describe('createUserLocationFocus — tek seferlik ilk konum odaklanması', () => {
  it('POZİTİF: odak etkin + ilk konum → BİR kez uç; sonraki güncellemeler uçmaz', () => {
    const focus = createUserLocationFocus();
    // İlk düzeltme (tur başladı, konum geldi)
    expect(focus.consume(true, true)).toBe(true);
    // Sonraki ~1Hz güncellemeler — kamera hareketi YOK
    expect(focus.consume(true, true)).toBe(false);
    expect(focus.consume(true, true)).toBe(false);
  });

  it('POZİTİF: odak kapatılıp açılırsa yeniden silahlanır (durdur → devam et)', () => {
    const focus = createUserLocationFocus();
    expect(focus.consume(true, true)).toBe(true);
    focus.onFocusEnabledChange(false); // Durdur → preview/odak kapalı
    focus.onFocusEnabledChange(true); // Devam et → odak yeniden etkin
    expect(focus.consume(true, true)).toBe(true); // yeniden uç
    expect(focus.consume(true, true)).toBe(false);
  });

  it('NEGATİF: odak kapalıyken (preview / GPS reddi) ASLA uçmaz', () => {
    const focus = createUserLocationFocus();
    // Önizleme aşaması: konum verisi olsa bile odak kapalı
    expect(focus.consume(false, true)).toBe(false);
    expect(focus.consume(false, true)).toBe(false);
    // Silah tüketilmedi: odak açılınca ilk düzeltmede uçar
    expect(focus.consume(true, true)).toBe(true);
  });

  it('NEGATİF: konum YOKKEN uçmaz; silah tüketilmez', () => {
    const focus = createUserLocationFocus();
    // Tur başladı ama henüz ilk GPS düzeltmesi gelmedi
    expect(focus.consume(true, false)).toBe(false);
    expect(focus.consume(true, false)).toBe(false);
    // İlk düzeltme geldiğinde uçar
    expect(focus.consume(true, true)).toBe(true);
  });

  it('NEGATİF: odak etkinleşme bildirimi silahı DEĞİŞTİRMEZ (tüketilmişse tüketilmiş kalır)', () => {
    const focus = createUserLocationFocus();
    expect(focus.consume(true, true)).toBe(true);
    // Odak zaten açıkken tekrar etkinleşme çağrısı uçuşu YENİLEMEZ
    focus.onFocusEnabledChange(true);
    expect(focus.consume(true, true)).toBe(false);
  });
});
