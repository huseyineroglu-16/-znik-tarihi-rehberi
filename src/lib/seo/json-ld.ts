/**
 * JSON-LD üretimi — spec §13.6 (structured data güvenliği).
 *
 * Politika: seo-multicity; uygulama: public-web.
 * - Yalnızca server-side doğrulanmış/sanitize edilmiş DB verisinden üretilir.
 * - Serileştirme `<`, `>`, `&` ve U+2028/2029 karakterlerini escape eder →
 *   `</script>` dizisi JSON-LD bloğunda ASLA ham halde geçmez (script
 *   injection kapanır). Admin/user HTML'i ham biçimde ASLA birleştirilmez.
 * - openingHours/priceRange gibi şema alanları v1'de YAYINLANMAZ (alan
 *   biçimi içerik ekibiyle netleşmeden doğrulanmamış veri emit edilmez).
 */

/** Güvenli JSON-LD script içeriği: JSON.stringify + HTML escape. */
export function safeJsonLdScriptContent(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Metin alanı: kontrol karakterleri temizlenmiş, sınırlı uzunlukta string. */
function cleanText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return undefined;
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1).trimEnd()}…` : cleaned;
}

function geo(lat: number, lng: number) {
  return {
    '@type': 'GeoCoordinates',
    latitude: lat,
    longitude: lng,
  };
}

/** TouristAttraction — eser detay sayfası (spec §13.6). */
export function buildTouristAttractionJsonLd(input: {
  name: string;
  description?: string;
  url: string;
  image?: string | null;
  lat: number;
  lng: number;
  address?: string | null;
}): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'TouristAttraction',
    name: cleanText(input.name, 200),
    ...(cleanText(input.description, 500) !== undefined
      ? { description: cleanText(input.description, 500) }
      : {}),
    url: input.url,
    ...(input.image ? { image: input.image } : {}),
    geo: geo(input.lat, input.lng),
    ...(cleanText(input.address, 300) !== undefined
      ? {
          address: {
            '@type': 'PostalAddress',
            streetAddress: cleanText(input.address, 300),
            addressCountry: 'TR',
          },
        }
      : {}),
  };
}

/** TouristTrip — rota detay sayfası (spec §13.6). */
export function buildTouristTripJsonLd(input: {
  name: string;
  description?: string;
  url: string;
  stops: ReadonlyArray<{ name: string; url?: string }>;
}): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'TouristTrip',
    name: cleanText(input.name, 200),
    ...(cleanText(input.description, 500) !== undefined
      ? { description: cleanText(input.description, 500) }
      : {}),
    url: input.url,
    ...(input.stops.length > 0
      ? {
          itemListElement: input.stops.map((stop, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            ...(cleanText(stop.name, 200) !== undefined
              ? { item: { '@type': 'TouristAttraction', name: cleanText(stop.name, 200)!, ...(stop.url ? { url: stop.url } : {}) } }
              : {}),
          })),
        }
      : {}),
  };
}

/** ItemList[Place] — yemek/mola list sayfaları (spec §13.6). */
export function buildPlaceItemListJsonLd(
  input: {
    name: string;
    url: string;
    places: ReadonlyArray<{
      name: string;
      lat: number;
      lng: number;
      address?: string | null;
      phone?: string | null;
    }>;
  },
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: cleanText(input.name, 200),
    url: input.url,
    itemListElement: input.places.map((place, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      item: {
        '@type': 'Place',
        name: cleanText(place.name, 200),
        geo: geo(place.lat, place.lng),
        ...(cleanText(place.address, 300) !== undefined
          ? {
              address: {
                '@type': 'PostalAddress',
                streetAddress: cleanText(place.address, 300),
                addressCountry: 'TR',
              },
            }
          : {}),
        ...(cleanText(place.phone, 30) !== undefined
          ? { telephone: cleanText(place.phone, 30) }
          : {}),
      },
    })),
  };
}
