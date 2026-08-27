/**
 * Google encoded polyline decoder — saf fonksiyon (spec §8.3 rota geometrisi;
 * Mapbox Directions `geometries=polyline6` yanıtı).
 *
 * Sahiplik: map-3d-pwa (routing çekirdeğinin saf parçası).
 * Harici bağımlılık YOK; tarayıcı/Node API'si YOK — aynı kod server
 * adapter'ı ve (ileride) client tarafından yeniden kullanılır
 * (AGENTS.md §4 tek kanonik implementasyon).
 *
 * Fail-closed sözleşme (BELGELENMİŞ):
 *  - Boş girdi → boş dizi (boş geometri anlamına gelir; çağıran katman
 *    boş geometriyi reddetmekle yükümlüdür — bu decoder sessizce veri
 *    UYDURMAZ).
 *  - Bozuk girdi → PolylineDecodeError THROW:
 *      * geçersiz karakter (alfabe dışı; string için charCode 63–126,
 *        Uint8Array/Buffer için byte 63–126),
 *      * kesik varint (son karakterde continuation biti set),
 *      * tek sayıda varint (enlem var, boylam yok),
 *      * sınırsız continuation (DoS valfi: shift > 30 → hata).
 *
 * Not: Bu fonksiyon WGS84 aralık doğrulaması YAPMAZ — saf decode'dır.
 * Aralık doğrulaması (|lat| ≤ 90, |lng| ≤ 180) çağıran adapter'ın
 * sorumluluğudur (map-3d-geo kuralı: WGS84 validasyonu zorunlu).
 */

import type { LatLng } from '@/lib/providers/types';

export type PolylinePrecision = 5 | 6;

/** Kodlanmış alfabe: karakter/bayt kodu 63–126 aralığında olmalıdır. */
const MIN_CHAR_CODE = 63;
const MAX_CHAR_CODE = 126;
/** 32-bit güvenlik valfi: continuation biti bu kaydırmayı aşarsa hata. */
const MAX_SHIFT = 30;

/** Bozuk polyline girdisi — mesaj girdi içeriğini İÇERMEZ (spec §16.2). */
export class PolylineDecodeError extends Error {
  constructor(reason: string) {
    super(`polyline: ${reason}`);
    this.name = 'PolylineDecodeError';
  }
}

interface VarintRead {
  readonly value: number;
  readonly nextIndex: number;
}

/** `index` konumundaki kod birimini verir (string→charCode, bytes→byte). */
function codeAt(input: string | Uint8Array, index: number): number {
  return typeof input === 'string'
    ? input.charCodeAt(index)
    : (input[index] as number);
}

/** `start` konumundan bir varint okur; continuation biti temizlenene dek. */
function readVarint(
  input: string | Uint8Array,
  start: number,
): VarintRead {
  let result = 0;
  let shift = 0;
  let index = start;
  const length = input.length;

  for (;;) {
    if (index >= length) {
      throw new PolylineDecodeError('truncated varint');
    }
    const code = codeAt(input, index);
    index += 1;
    if (code < MIN_CHAR_CODE || code > MAX_CHAR_CODE) {
      throw new PolylineDecodeError('invalid character');
    }
    if (shift > MAX_SHIFT) {
      throw new PolylineDecodeError('varint too long');
    }
    const chunk = code - MIN_CHAR_CODE;
    result |= (chunk & 0x1f) << shift;
    if ((chunk & 0x20) === 0) {
      return { value: result, nextIndex: index };
    }
    shift += 5;
  }
}

/** Zigzag çözümü: (value & 1) ? ~(value >> 1) : (value >> 1) */
function zigzagDecode(value: number): number {
  return (value & 1) === 1 ? ~(value >> 1) : value >> 1;
}

/**
 * Google encoded polyline çözer.
 *
 * @param input     Kodlanmış polyline (string veya Buffer/Uint8Array).
 * @param precision Ondalık hassasiyet (5 = klasik Google, 6 = Mapbox
 *                  Directions `geometries=polyline6`). Default 5.
 * @returns Nokta listesi; boş girdi → boş dizi. Bozuk girdi →
 *          PolylineDecodeError (fail-closed).
 */
export function decodePolyline(
  input: string | Uint8Array,
  precision: PolylinePrecision = 5,
): LatLng[] {
  const factor = 10 ** precision;
  const coordinates: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < input.length) {
    const latPart = readVarint(input, index);
    index = latPart.nextIndex;
    const lngPart = readVarint(input, index);
    index = lngPart.nextIndex;

    lat += zigzagDecode(latPart.value);
    lng += zigzagDecode(lngPart.value);
    coordinates.push({ lat: lat / factor, lng: lng / factor });
  }

  return coordinates;
}
