import type { Metadata } from 'next';
import { listPublishedPlaces } from '@/lib/api/public-queries';
import type { PublicCityRecord } from '@/lib/api/public-queries';
import type { LanguageCode } from '@/lib/providers/types';
import { resolveTranslation } from '@/lib/i18n/translations';
import { buildPageMetadata } from '@/lib/seo/page-metadata';
import { canonicalOriginOrNull } from '@/lib/seo/site-url';
import { buildPlaceItemListJsonLd } from '@/lib/seo/json-ld';
import { AppBar } from '@/components/AppBar';
import { CityNav } from '@/components/CityNav';
import { JsonLd } from '@/components/JsonLd';
import { PlaceCard } from '@/components/cards/PlaceCard';
import { SponsorListSlot } from '@/components/slots/SponsorListSlot';

/**
 * Yemek/mola ortak liste görünümü (spec §9.2 /{city}/yemek, /{city}/mola).
 *
 * - Kategori whitelist'i spec §12.2'den (food/break türleri) — sabit, server-side.
 * - Faz 5'te YALNIZ organik published mekanlar; sponsorlu öneriler Faz 8'de
 *   server-side boost + ZORUNLU etiketle SponsorListSlot'a bağlanacak (§12.9).
 * - JSON-LD: ItemList[Place] — yalnız sanitized DB verisinden (§13.6).
 */

export type PlaceListKind = 'food' | 'break';

/** spec §12.2 öneri türü kategori whitelist'leri. */
export const PLACE_CATEGORY_WHITELIST: Readonly<
  Record<PlaceListKind, readonly string[]>
> = {
  food: ['restaurant', 'local_food', 'breakfast', 'fast_food'],
  break: ['cafe', 'coffee_shop', 'tea_garden', 'dessert_shop', 'rest_point'],
};

const PAGE_COPY: Readonly<
  Record<
    PlaceListKind,
    Record<'tr' | 'en', { title: string; description: string; empty: string }>
  >
> = {
  food: {
    tr: {
      title: 'Yemek',
      description: 'Şehirdeki yayınlanmış yemek mekânları.',
      empty: 'Henüz yemek mekânı yok.',
    },
    en: {
      title: 'Food',
      description: 'Published food places in the city.',
      empty: 'No food places yet.',
    },
  },
  break: {
    tr: {
      title: 'Mola',
      description: 'Şehirdeki yayınlanmış mola noktaları.',
      empty: 'Henüz mola noktası yok.',
    },
    en: {
      title: 'Break',
      description: 'Published break spots in the city.',
      empty: 'No break spots yet.',
    },
  },
};

export function placeListMetadata(
  city: PublicCityRecord,
  lang: LanguageCode,
  defaultLang: LanguageCode,
  kind: PlaceListKind,
): Metadata {
  const copy = PAGE_COPY[kind][lang];
  const cityName = resolveTranslation(city.name, lang);
  return buildPageMetadata({
    path: `/${city.slug}/${kind === 'food' ? 'yemek' : 'mola'}`,
    lang,
    defaultLang,
    supportedLangs: city.supportedLangs,
    title: `${copy.title} — ${cityName}`,
    description: copy.description,
    ogImage: city.coverImage,
  });
}

export async function PlaceListView({
  city,
  lang,
  defaultLang,
  kind,
}: {
  city: PublicCityRecord;
  lang: LanguageCode;
  defaultLang: LanguageCode;
  kind: PlaceListKind;
}) {
  const copy = PAGE_COPY[kind][lang];
  const path = `/${city.slug}/${kind === 'food' ? 'yemek' : 'mola'}`;

  const places = await listPublishedPlaces(city.id, PLACE_CATEGORY_WHITELIST[kind]);
  const origin = canonicalOriginOrNull();

  const jsonLd = buildPlaceItemListJsonLd({
    name: copy.title,
    url: origin ? `${origin}${path}` : path,
    places: places.map((place) => ({
      name: resolveTranslation(place.name, lang) || place.slug,
      lat: place.lat,
      lng: place.lng,
      address: place.address,
      phone: place.phone,
    })),
  });

  return (
    <main className="app-shell">
      <JsonLd data={jsonLd} />
      <AppBar
        citySlug={city.slug}
        lang={lang}
        defaultLang={defaultLang}
        title={copy.title}
      />

      <div className="app-shell__body">
        <h1 className="section__title">{copy.title}</h1>

        {places.length === 0 ? (
          <p className="empty-state">{copy.empty}</p>
        ) : (
          <ul className="card-list">
            {places.map((place) => (
              <li key={place.slug}>
                <PlaceCard place={place} lang={lang} />
              </li>
            ))}
          </ul>
        )}

        {/* Faz 8 boundary — sponsorlu öneriler server-side boost + ZORUNLU
            sponsor etiketiyle buraya bağlanacak (spec §12.9). */}
        <SponsorListSlot />
      </div>

      <CityNav
        citySlug={city.slug}
        lang={lang}
        defaultLang={defaultLang}
        current={kind === 'food' ? 'yemek' : 'mola'}
      />
    </main>
  );
}
