import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { listPublishedRoutes } from '@/lib/api/public-queries';
import { getCityMapData } from '@/lib/map/city-map-data';
import { resolveTranslation } from '@/lib/i18n/translations';
import { SUPPORTED_LANGUAGES } from '@/lib/i18n/languages';
import { buildPageMetadata, languageUrl } from '@/lib/seo/page-metadata';
import { resolveCityPageContext } from '@/lib/pages/city-context';
import { RouteCard } from '@/components/cards/RouteCard';
import { CityQuickActions } from '@/components/CityQuickActions';
import { listPublishedSites } from '@/lib/api/public-queries';
import { resolveRoutingProviderKind } from '@/lib/routing/provider-kind';
import { CityOverlayHost } from '@/components/CityOverlayHost';
import type { RouteBuilderSite } from '@/components/route-builder/RouteBuilderClient';

/**
 * /{city} — şehir ana sayfası (spec §9.2, §13.1).
 *
 * Güvenlik: citySlug server-side validate + published şehir DB kontrolü
 * (resolveCityPageContext → kanonik helper'lar); unpublished şehir 404.
 * Rota listesi YALNIZ published içerikten listelenir ve overlay kartında
 * yaşar: CityNav "Rota" sekmesi paneli açar (RoutesOverlaySection — client
 * sarmalayıcı; `/rota` sayfası deep-link/SEO yüzeyi olarak durur).
 * Ana sayfa tam ekran harita, üst yüzen aksiyonlar ve alt navigasyon
 * çubuğundan oluşur.
 * Harita bu fazda yuva (placeholder) — Faz 6'da map-3d-pwa gömer.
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
  const { city: cityRecord, lang } = ctx;
  const name = resolveTranslation(cityRecord.name, lang);
  return buildPageMetadata({
    path: `/${cityRecord.slug}`,
    lang,
    defaultLang: ctx.defaultLang,
    supportedLangs: cityRecord.supportedLangs,
    title: lang === 'en' ? `${name} — Historical Guide` : `${name} — Tarihi Rehber`,
    description:
      lang === 'en'
        ? `Discover the historical sites, routes and stories of ${name}.`
        : `${name} tarihi yapılarını, rotalarını ve hikâyelerini keşfedin.`,
    ogImage: cityRecord.coverImage,
  });
}

export default async function CityPage({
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

  // Published rotalar (overlay kartı için), harita verisi ve siteler.
  const [routes, mapData, sites] = await Promise.all([
    listPublishedRoutes(cityRecord.id),
    // Faz 6: harita verisi (map-3d-pwa yardımcısı — published-only)
    getCityMapData(cityRecord.slug, lang),
    listPublishedSites(cityRecord.id),
  ]);

  const builderSites: RouteBuilderSite[] = sites.map((site) => ({
    slug: site.slug,
    name: resolveTranslation(site.name, lang) || site.slug,
    lat: site.lat,
    lng: site.lng,
  }));

  const approximate = resolveRoutingProviderKind() === 'local';

  const cityName = resolveTranslation(cityRecord.name, lang);
  // Dil seçici: kanonik dil whitelist'i ∩ şehrin desteklediği diller
  // (hreflang ile aynı kesiim — §13.3; serbest dil değeri YOK).
  const langs = SUPPORTED_LANGUAGES.filter((code) =>
    cityRecord.supportedLangs.includes(code),
  );

return (
    <main className="city-home">
      <CityOverlayHost
        citySlug={cityRecord.slug}
        lang={lang}
        defaultLang={defaultLang}
        center={{ lat: cityRecord.centerLat, lng: cityRecord.centerLng }}
        zoom={cityRecord.defaultZoom}
        approximate={approximate}
        builderSites={builderSites}
        cityMarkers={mapData.markers}
        cityModels={mapData.models}
        routeTitle={lang === 'en' ? 'Routes' : 'Rotalar'}
        routeCloseLabel={lang === 'en' ? 'Close routes panel' : 'Rota panelini kapat'}
        routeCreateLabel={lang === 'en' ? 'Create your own route' : 'Kendi rotanı oluştur'}
      >
        {routes.length === 0 ? (
          <p className="empty-state">
            {lang === 'en' ? 'No routes yet.' : 'Henüz rota yok.'}
          </p>
        ) : (
          <ul className="card-list">
            {routes.map((route) => (
              <li key={route.slug}>
                <RouteCard
                  route={route}
                  citySlug={cityRecord.slug}
                  lang={lang}
                  defaultLang={defaultLang}
                />
              </li>
            ))}
          </ul>
        )}
      </CityOverlayHost>

      {/* Küçük yüzen cam header: şehir adı + dil seçici (whitelist diller) */}
      <header className="city-home__header">
        <div>
          <h1 className="city-home__title">{cityName || cityRecord.slug}</h1>
          <p className="city-home__country">{cityRecord.country}</p>
        </div>
        {langs.length > 1 ? (
          <nav
            className="city-home__langs"
            aria-label={lang === 'en' ? 'Language' : 'Dil'}
          >
            {langs.map((code) =>
              code === lang ? (
                <span
                  key={code}
                  className="city-home__lang city-home__lang--active"
                  aria-current="true"
                >
                  {code.toUpperCase()}
                </span>
              ) : (
                <Link
                  key={code}
                  className="city-home__lang"
                  href={languageUrl(`/${cityRecord.slug}`, code, defaultLang)}
                  hrefLang={code}
                >
                  {code.toUpperCase()}
                </Link>
              ),
            )}
          </nav>
        ) : null}
      </header>

      {/* Sağ üstte yüzen Koleksiyon (★) ve İndir (⬇) hızlı butonları */}
      <CityQuickActions
        citySlug={cityRecord.slug}
        lang={lang}
        defaultLang={defaultLang}
      />
    </main>
  );
}
