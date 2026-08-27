import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { listPublishedSites } from '@/lib/api/public-queries';
import { getCityMapData } from '@/lib/map/city-map-data';
import { resolveTranslation } from '@/lib/i18n/translations';
import { resolveRoutingProviderKind } from '@/lib/routing/provider-kind';
import { buildPageMetadata } from '@/lib/seo/page-metadata';
import { resolveCityPageContext } from '@/lib/pages/city-context';
import { AppBar } from '@/components/AppBar';
import { CityNav } from '@/components/CityNav';
import {
  RouteBuilderClient,
  type RouteBuilderSite,
} from '@/components/route-builder/RouteBuilderClient';

/**
 * /{city}/rota/olustur — rota oluşturma (spec §9.2, §13.1).
 *
 * Statik segment; [slug] dinamik segmentinden önceliklidir. Bu önceliğe
 * GÜVENİLMEZ — rota/[slug] sayfasında da `olustur` slug'ı reddedilir
 * (savunma derinliği, blueprint §3).
 *
 * Server tarafı: yalnız published eserleri (koordinatlar dahil — public
 * içerik) görünen veri olarak client'a verir; getCityMapData ile şehir
 * markerları (ev sahibi parite) geçirilir. Seçim durumu client-side;
 * optimize isteği /api/routes/optimize'e gider ve server-side validasyon
 * otoritedir (client koordinatları güven kaynağı değildir).
 *
 * Düzen: city-home deseniyle aynı full-viewport harita + sheet görünümü
 * (AppBar/CityNav kalır — mobilde kompakt). Tek haritalı akış
 * (seçim → önizleme → canlı navigasyon) RouteBuilderClient'tedir
 * (map-3d-pwa); `approximate` kanonik provider-kind yardımcısından
 * türetilir (ROUTING_PROVIDER=local → yaklaşık rota; ADR-0010).
 */
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ city: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const { city } = await params;
  const ctx = await resolveCityPageContext(city, await searchParams);
  if (!ctx) return {};
  return buildPageMetadata({
    path: `/${ctx.city.slug}/rota/olustur`,
    lang: ctx.lang,
    defaultLang: ctx.defaultLang,
    supportedLangs: ctx.city.supportedLangs,
    title: ctx.lang === 'en' ? 'Create a route' : 'Rota oluştur',
    description:
      ctx.lang === 'en'
        ? 'Pick published sites and build your own route.'
        : 'Yayınlanmış eserleri seçip kendi rotanı oluştur.',
  });
}

export default async function RouteCreatePage({
  params,
  searchParams,
}: {
  params: Promise<{ city: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { city: cityParam } = await params;
  const ctx = await resolveCityPageContext(cityParam, await searchParams);
  if (!ctx) notFound();
  const { city: cityRecord, lang, defaultLang } = ctx;

  const [sites, mapData] = await Promise.all([
    listPublishedSites(cityRecord.id),
    // Şehir markerları (published-only) — seçim/önizleme haritası paritesi
    getCityMapData(cityRecord.slug, lang),
  ]);
  const builderSites: RouteBuilderSite[] = sites.map((site) => ({
    slug: site.slug,
    name: resolveTranslation(site.name, lang) || site.slug,
    // Koordinatlar published server sorgusundan olduğu gibi aktarılır
    // (public içerik); doğrulama/uydurma YOK — server validasyonu
    // optimize API'sinde otoritedir.
    lat: site.lat,
    lng: site.lng,
  }));

  return (
    <main className="route-create-page">
      <AppBar
        citySlug={cityRecord.slug}
        lang={lang}
        defaultLang={defaultLang}
        title={lang === 'en' ? 'Create a route' : 'Rota oluştur'}
      />
      <RouteBuilderClient
        sites={builderSites}
        lang={lang}
        citySlug={cityRecord.slug}
        center={{ lat: cityRecord.centerLat, lng: cityRecord.centerLng }}
        zoom={cityRecord.defaultZoom}
        approximate={resolveRoutingProviderKind() === 'local'}
        cityMarkers={mapData.markers}
      />
      <CityNav
        citySlug={cityRecord.slug}
        lang={lang}
        defaultLang={defaultLang}
        current="rota"
      />
    </main>
  );
}
