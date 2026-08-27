import { describe, expect, it } from 'vitest';
import {
  PolylineDecodeError,
  decodePolyline,
} from '@/lib/routing/polyline';

/**
 * Bilinen referans değerler:
 *  - precision 5: Google dokümantasyonundaki kanonik örnek.
 *  - precision 6: aynı algoritmanın 1e6 faktörlü üretimi (bağımsız
 *    referans encoder ile üretilmiş sabit vektör).
 */
const GOOGLE_EXAMPLE_P5 = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';
const GOOGLE_EXAMPLE_P5_POINTS = [
  { lat: 38.5, lng: -120.2 },
  { lat: 40.7, lng: -120.95 },
  { lat: 43.252, lng: -126.453 },
];

const KNOWN_P6 = 'wzrblAwt}tw@_ePwuBnueA_`F';
const KNOWN_P6_POINTS = [
  { lat: 40.4295, lng: 29.7199 },
  { lat: 40.4383, lng: 29.7218 },
  { lat: 40.4021, lng: 29.7254 },
];

describe('decodePolyline — pozitif (spec §8.3 rota geometrisi)', () => {
  it('bilinen precision-5 değeri (Google kanonik örneği)', () => {
    expect(decodePolyline(GOOGLE_EXAMPLE_P5, 5)).toEqual(
      GOOGLE_EXAMPLE_P5_POINTS,
    );
  });

  it('bilinen precision-6 değeri (Mapbox polyline6)', () => {
    expect(decodePolyline(KNOWN_P6, 6)).toEqual(KNOWN_P6_POINTS);
  });

  it('default precision 5’tir', () => {
    expect(decodePolyline(GOOGLE_EXAMPLE_P5)).toEqual(
      GOOGLE_EXAMPLE_P5_POINTS,
    );
  });

  it('Buffer/Uint8Array girdisi string ile aynı sonucu verir', () => {
    const asBuffer = Buffer.from(KNOWN_P6, 'utf8');
    expect(decodePolyline(asBuffer, 6)).toEqual(KNOWN_P6_POINTS);
    expect(decodePolyline(new Uint8Array(asBuffer), 6)).toEqual(
      KNOWN_P6_POINTS,
    );
  });

  it('tek nokta ve negatif koordinatlar doğru çözülür', () => {
    // (0,0) → "??"; (0,-1e-5) precision 5 → "?@"
    expect(decodePolyline('??')).toEqual([{ lat: 0, lng: 0 }]);
    expect(decodePolyline('?@')).toEqual([
      { lat: 0, lng: -0.00001 },
    ]);
  });

  it('boş girdi → boş dizi (belgelenmiş sözleşme; veri uydurulmaz)', () => {
    expect(decodePolyline('', 5)).toEqual([]);
    expect(decodePolyline(new Uint8Array(0), 6)).toEqual([]);
  });
});

describe('decodePolyline — negatif / fail-closed', () => {
  it('kesik varint (son karakterde continuation biti) → throw', () => {
    // 'i' (95) continuation biti taşır; varint tamamlanmamış.
    expect(() => decodePolyline('_p~i', 5)).toThrow(PolylineDecodeError);
  });

  it('tek sayıda varint (enlem var, boylam yok) → throw', () => {
    // Tek bir tam varint '?' (chunk 0, continuation yok).
    expect(() => decodePolyline('?', 5)).toThrow(PolylineDecodeError);
  });

  it('alfabe dışı karakter → throw', () => {
    expect(() => decodePolyline('_p~iF ~ps|U', 5)).toThrow(
      PolylineDecodeError,
    );
    expect(() => decodePolyline('_p~iFçps|U', 5)).toThrow(
      PolylineDecodeError,
    );
  });

  it('Uint8Array girdisinde alfabe dışı byte → throw', () => {
    expect(() =>
      decodePolyline(new Uint8Array([63, 200, 63]), 5),
    ).toThrow(PolylineDecodeError);
    expect(() => decodePolyline(new Uint8Array([10]), 5)).toThrow(
      PolylineDecodeError,
    );
  });

  it('sınırsız continuation (DoS valfi) → throw', () => {
    // 8 devam chunk'ı: shift 35 > 30 → fail-closed.
    const endless = String.fromCharCode(95).repeat(8);
    expect(() => decodePolyline(endless, 5)).toThrow(PolylineDecodeError);
  });

  it('hata mesajı girdi içeriğini sızdırmaz (spec §16.2)', () => {
    const secret = 'SUPERSECRETVALUE';
    try {
      decodePolyline(`?${secret}`);
      expect.unreachable('decode should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(PolylineDecodeError);
      expect((error as Error).message).not.toContain(secret);
    }
  });
});
