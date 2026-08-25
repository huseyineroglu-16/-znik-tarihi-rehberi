import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  listPublishedPhotoPoints,
  listPublishedRoutes,
  listPublishedSites,
} from '@/lib/api/public-queries';
import { getCityMapData } from '@/lib/map/city-map-data';
import { resolveTranslation } from '@/lib/i18n/translations';
import { SUPPORTED_LANGUAGES } from '@/lib/i18n/languages';
import { buildPageMetadata, languageUrl } from '@/lib/seo/page-metadata';
import { resolveCityPageContext } from '@/lib/pages/city-context';
import { CityNav } from '@/components/CityNav';
import { SiteCard } from '@/components/cards/SiteCard';
import { RouteCard } from '@/components/cards/RouteCard';
import { MapSlot } from '@/components/slots/MapSlot';

/**
 * /{city} — şehir ana sayfası (spec §9.2, §13.1).
 *
 * Güvenlik: citySlug server-side validate + published şehir DB kontrolü
 * (resolveCityPageContext → kanonik helper'lar); unpublished şehir 404.
 * Öne çıkan eserler ve tema rotaları YALNIZ published içerikten listelenir.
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

  const [featuredSites, routes, photoPoints, mapData] = await Promise.all([
    listPublishedSites(cityRecord.id, { featuredOnly: true, take: 6 }),
    listPublishedRoutes(cityRecord.id),
    listPublishedPhotoPoints(cityRecord.id),
    // Faz 6: harita verisi (map-3d-pwa yardımcısı — published-only)
    getCityMapData(cityRecord.slug, lang),
  ]);

  const cityName = resolveTranslation(cityRecord.name, lang);
  const withLang = (path: string) => languageUrl(path, lang, defaultLang);
  // Dil seçici: kanonik dil whitelist'i ∩ şehrin desteklediği diller
  // (hreflang ile aynı kesiim — §13.3; serbest dil değeri YOK).
  const langs = SUPPORTED_LANGUAGES.filter((code) =>
    cityRecord.supportedLangs.includes(code),
  );

  // Küçük yüzen hızlı eylemler (büyük menü YOK — task kısıtı). İkonlar
  // dekoratif; erişilebilir ad kısa etikettir.
  const quickActions = [
    {
      path: `/${cityRecord.slug}/kesfet`,
      icon: '🏛',
      label: lang === 'en' ? 'Explore' : 'Keşfet',
    },
    {
      path: `/${cityRecord.slug}/rota`,
      icon: '🧭',
      label: lang === 'en' ? 'Routes' : 'Rota',
    },
    {
      path: `/${cityRecord.slug}/yemek`,
      icon: '🍽',
      label: lang === 'en' ? 'Food' : 'Yemek',
    },
    {
      path: `/${cityRecord.slug}/mola`,
      icon: '☕',
      label: lang === 'en' ? 'Break' : 'Mola',
    },
  ];

  return (
    <main className="city-home">
      {/* Tam ekran harita (100dvh, full-bleed) — sınıf globals.css'te;
          inline style YOK (CSP style-src 'self'). */}
      <div className="city-home__map">
        <MapSlot
          citySlug={cityRecord.slug}
          centerLat={cityRecord.centerLat}
          centerLng={cityRecord.centerLng}
          defaultZoom={cityRecord.defaultZoom}
          lang={lang}
          markers={mapData.markers}
          models={mapData.models}
        />
      </div>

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

      <nav
        className="quick-actions"
        aria-label={lang === 'en' ? 'Quick actions' : 'Hızlı eylemler'}
      >
        {quickActions.map((action) => (
          <Link
            key={action.path}
            className="quick-actions__btn"
            href={withLang(action.path)}
          >
            <span aria-hidden="true">{action.icon}</span>
            <small>{action.label}</small>
          </Link>
        ))}
      </nav>

      {/* Bottom sheet: tutamaç (peek) her zaman görünür; dokununca içerik
          açılır. JS'siz <details> — server component kalır. */}
      <details className="sheet">
        <summary className="sheet__handle">
          <span className="sheet__grip">
            {lang === 'en' ? 'Highlights & routes' : 'Öne çıkanlar ve rotalar'}
          </span>
          <span className="sheet__hint">
            {lang === 'en'
              ? `${featuredSites.length} sites · ${routes.length} routes — tap to open`
              : `${featuredSites.length} eser · ${routes.length} rota — açmak için dokun`}
          </span>
        </summary>
        <div className="sheet__body">
          <section className="section" aria-labelledby="featured-heading">
            <h2 className="section__title" id="featured-heading">
              {lang === 'en' ? 'Featured sites' : 'Öne çıkan eserler'}
            </h2>
            {featuredSites.length === 0 ? (
              <p className="empty-state">
                {lang === 'en' ? 'No sites yet.' : 'Henüz eser yok.'}
              </p>
            ) : (
              <ul className="rail">
                {featuredSites.map((site) => (
                  <li key={site.slug}>
                    <SiteCard
                      site={site}
                      citySlug={cityRecord.slug}
                      lang={lang}
                      defaultLang={defaultLang}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="section" aria-labelledby="routes-heading">
            <h2 className="section__title" id="routes-heading">
              {lang === 'en' ? 'Themed routes' : 'Tema rotaları'}
            </h2>
            {routes.length === 0 ? (
              <p className="empty-state">
                {lang === 'en' ? 'No routes yet.' : 'Henüz rota yok.'}
              </p>
            ) : (
              <ul className="rail">
                {routes.slice(0, 6).map((route) => (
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
          </section>

          {photoPoints.length > 0 ? (
            <section className="section" aria-labelledby="photo-points-heading">
              <h2 className="section__title" id="photo-points-heading">
                {lang === 'en' ? 'Photo spots' : 'Fotoğraf noktaları'}
              </h2>
              <ul className="card-list">
                {photoPoints.map((point, index) => (
                  <li key={index}>
                    <strong>{resolveTranslation(point.name, lang)}</strong>
                    {point.bestTime ? <span> · {point.bestTime}</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </details>

      {/* Küçük alt tab-bar (tüm şehir sayfalarında ortak) */}
      <CityNav
        citySlug={cityRecord.slug}
        lang={lang}
        defaultLang={defaultLang}
        current="home"
      />
    </main>
  );
}
