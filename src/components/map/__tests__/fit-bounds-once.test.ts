import { describe, expect, it } from 'vitest';
import { createFitBoundsOnce } from '@/components/map/fit-bounds-once';

/**
 * fit-bounds-once — önizleme fitBounds tek seferlik tüketim makinesi
 * (map-3d-pwa; spec §8.3 rota önizleme: harita TÜM ROTAYI gösterir).
 *
 * Kabul kriterleri: ready'de bir kez uçuş; bbox yokken silah tükenmez;
 * "Durdur" (prop'un yerinde kalması) YENİDEN tetiklemez; yeniden silahlanma
 * yalnızca harita örneği değişiminde (epoch).
 */

const BBOX = { west: 29.71, south: 40.43, east: 29.73, north: 40.45 };

describe('createFitBoundsOnce — tek seferlik fitBounds kararı', () => {
  it('POZİTİF: hazır + bbox → BİR kez uç; ikinci consume UÇMAZ', () => {
    const machine = createFitBoundsOnce();
    expect(machine.consume(BBOX, true)).toBe(true);
    expect(machine.consume(BBOX, true)).toBe(false);
  });

  it('POZİTİF: harita hazır DEĞİLSE uçmaz; silah tükenmez (hazır olunca uçar)', () => {
    const machine = createFitBoundsOnce();
    expect(machine.consume(BBOX, false)).toBe(false);
    expect(machine.consume(BBOX, true)).toBe(true);
  });

  it('POZİTİF: bbox yok (plan yüklenmedi) → uçmaz; silah tükenmez (plan gelince uçar)', () => {
    const machine = createFitBoundsOnce();
    expect(machine.consume(null, true)).toBe(false);
    expect(machine.consume(undefined, true)).toBe(false);
    expect(machine.consume(BBOX, true)).toBe(true);
  });

  it('NEGATİF: tüketimden sonra prop’un yerinde kalması ("Durdur") YENİDEN uçurmaz', () => {
    const machine = createFitBoundsOnce();
    expect(machine.consume(BBOX, true)).toBe(true);
    // fitBounds prop'u değişmedi/yerinde kaldı — kamera kullanıcıda kalır.
    expect(machine.consume(BBOX, true)).toBe(false);
    expect(machine.consume({ ...BBOX, north: 40.46 }, true)).toBe(false);
  });

  it('POZİTİF: harita örneği yeniden kuruldu (epoch değişimi) → yeniden silahlanır', () => {
    const machine = createFitBoundsOnce();
    machine.onMapInstanceChange(1);
    expect(machine.consume(BBOX, true)).toBe(true);
    // Aynı epoch tekrarı silahlamaz.
    machine.onMapInstanceChange(1);
    expect(machine.consume(BBOX, true)).toBe(false);
    // Yeni harita örneği (citySlug değişimi vb.) → yeni önizleme uçuşu.
    machine.onMapInstanceChange(2);
    expect(machine.consume(BBOX, true)).toBe(true);
  });
});
