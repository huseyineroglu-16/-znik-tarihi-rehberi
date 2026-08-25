import { describe, expect, it } from 'vitest';
import {
  buildPlaceItemListJsonLd,
  buildTouristAttractionJsonLd,
  buildTouristTripJsonLd,
  safeJsonLdScriptContent,
} from '../json-ld';

/**
 * spec §13.6 structured data güvenliği — kabul kriteri 4:
 * isim alanına `<script>` girildiğinde JSON-LD çıktısında `</script>`
 * dizisi GEÇMEZ.
 */
describe('safeJsonLdScriptContent (spec §13.6)', () => {
  it('`</script>` payloadı escape edilir — ham dizge geçmez', () => {
    const output = safeJsonLdScriptContent({
      name: '</script><script>alert(1)</script>',
    });
    expect(output).not.toContain('</script>');
    expect(output).not.toContain('<script>');
    expect(output).toContain('\\u003c');
  });

  it('`<`, `>`, `&` ve U+2028/2029 escape edilir', () => {
    const output = safeJsonLdScriptContent({
      v: '<b>&\u2028\u2029',
    });
    expect(output).not.toContain('<b>');
    expect(output).toContain('\\u003cb\\u003e');
    expect(output).toContain('\\u0026');
    expect(output).toContain('\\u2028');
    expect(output).toContain('\\u2029');
  });

  it('geçerli JSON olarak geri çözülebilir (escape sadece dizge içinde)', () => {
    const data = { name: 'Yeşil <Cami> & Co' };
    const output = safeJsonLdScriptContent(data);
    expect(JSON.parse(output)).toEqual(data);
  });
});

describe('JSON-LD builders (spec §13.6)', () => {
  it('TouristAttraction: sanitized alanlar + geo', () => {
    const ld = buildTouristAttractionJsonLd({
      name: 'Yeşil Cami',
      description: 'Simgesel cami',
      url: 'https://iznik.example/iznik/eser/yesil-cami',
      image: 'https://cdn.iznik.example/img.jpg',
      lat: 40.44,
      lng: 29.72,
      address: 'Yeşil Cami Sk.',
    });
    expect(ld['@type']).toBe('TouristAttraction');
    expect(ld['geo']).toEqual({
      '@type': 'GeoCoordinates',
      latitude: 40.44,
      longitude: 29.72,
    });
  });

  it('TouristAttraction: kontrol karakterli isim temizlenir', () => {
    const ld = buildTouristAttractionJsonLd({
      name: 'A\u0000\u0007B',
      url: 'https://iznik.example/x',
      lat: 1,
      lng: 2,
    });
    expect(ld['name']).toBe('A B');
  });

  it('TouristTrip: duraklar sıralı ListItem olarak girer', () => {
    const ld = buildTouristTripJsonLd({
      name: 'Surlar turu',
      url: 'https://iznik.example/iznik/rota/surlar',
      stops: [
        { name: 'İstanbul Kapısı', url: 'https://iznik.example/iznik/eser/kapi' },
        { name: 'Göl Kapısı' },
      ],
    });
    expect(ld['@type']).toBe('TouristTrip');
    const items = ld['itemListElement'] as Array<Record<string, unknown>>;
    expect(items).toHaveLength(2);
    expect(items[0]!['position']).toBe(1);
    expect(items[1]!['position']).toBe(2);
  });

  it('ItemList[Place]: mekanlar geo/adres/telefon ile listelenir', () => {
    const ld = buildPlaceItemListJsonLd({
      name: 'Yemek',
      url: 'https://iznik.example/iznik/yemek',
      places: [
        {
          name: 'Çınar Lokantası',
          lat: 40.43,
          lng: 29.71,
          address: 'Merkez',
          phone: '+902241112233',
        },
      ],
    });
    expect(ld['@type']).toBe('ItemList');
    const items = ld['itemListElement'] as Array<Record<string, unknown>>;
    const place = items[0]!['item'] as Record<string, unknown>;
    expect(place['@type']).toBe('Place');
    expect(place['telephone']).toBe('+902241112233');
  });
});
