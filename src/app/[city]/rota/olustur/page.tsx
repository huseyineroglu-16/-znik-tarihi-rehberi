import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { listPublishedSites } from '@/lib/api/public-queries';
import { resolveTranslation } from '@/lib/i18n/translations';
import { buildPageMetadata } from '@/lib/seo/page-metadata';
import { resolveCityPageContext } from '@/lib/pages/city-context';
import { AppBar } from '@/components/AppBar';
import { CityNav } from '@/components/CityNav';
import {
  RouteBuilderClient,
  type RouteBuilderSite,
} from '@/components/route-builder/RouteBuilderClient';

/**
 * /{city}/rota/olustur — rota oluşturma iskeleti (spec §9.2, §13.1).
 *
 * Statik segment; [slug] dinamik segmentinden önceliklidir. Bu önceliğe
 * GÜVENİLMEZ — rota/[slug] sayfasında da `olustur` slug'ı reddedilir
 * (savunma derinliği, blueprint §3).
 *
 * Server tarafı: yalnız published eserleri (koordinatlar dahil — public
 * içerik) görünen veri olarak client'a verir. Seçim durumu client-side;
 * optimize isteği /api/routes/optimize'e gider ve server-side validasyon
 * otoritedir (client koordinatları güven kaynağı değildir).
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

  const sites = await listPublishedSites(cityRecord.id);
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
    <main className="app-shell">
      <AppBar
        citySlug={cityRecord.slug}
        lang={lang}
        defaultLang={defaultLang}
        title={lang === 'en' ? 'Create a route' : 'Rota oluştur'}
      />
      <div className="app-shell__body">
        <RouteBuilderClient sites={builderSites} lang={lang} />
      </div>
      <CityNav
        citySlug={cityRecord.slug}
        lang={lang}
        defaultLang={defaultLang}
        current="rota"
      />
    </main>
  );
}
