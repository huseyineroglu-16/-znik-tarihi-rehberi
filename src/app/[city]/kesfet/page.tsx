import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import {
  listPublishedSiteCategories,
  listPublishedSites,
} from '@/lib/api/public-queries';
import { resolveTranslation } from '@/lib/i18n/translations';
import { buildPageMetadata, languageUrl } from '@/lib/seo/page-metadata';
import { resolveCityPageContext } from '@/lib/pages/city-context';
import { AppBar } from '@/components/AppBar';
import { CityNav } from '@/components/CityNav';
import { SiteCard } from '@/components/cards/SiteCard';

/**
 * /{city}/kesfet — öne çıkan eserler + tüm eserler + kategori filtresi
 * (spec §9.2, §13.1).
 *
 * Kategori filtresi SERVER-SIDEDIR ve whitelist'lidir: izinli değerler
 * published eserlerin DB'deki gerçek kategori setinden (listPublishedSiteCategories)
 * türetilir — bilinmeyen/`?kategori=` dışı değer YOK SAYILIR (tüm eserler
 * listelenir; sorguya serbest string SIZMAZ). Filtre linkleri yalnız
 * server-side inşa edilen internal path'lerdir.
 *
 * "Öne çıkanlar" bölümü şehir ana sayfasındaki bottom sheet'ten buraya
 * taşındı (task): featured eserler yalnız kanonik published sorgudan
 * (listPublishedSites — featuredOnly) listelenir.
 */

const CATEGORY_FILTER_PARAM = 'kategori';

function firstParamValue(
  value: string | string[] | undefined,
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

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
  const cityName = resolveTranslation(ctx.city.name, ctx.lang);
  return buildPageMetadata({
    path: `/${ctx.city.slug}/kesfet`,
    lang: ctx.lang,
    defaultLang: ctx.defaultLang,
    supportedLangs: ctx.city.supportedLangs,
    title: ctx.lang === 'en' ? `Explore ${cityName}` : `${cityName} — Keşfet`,
    description:
      ctx.lang === 'en'
        ? `All published historical sites in ${cityName}.`
        : `${cityName} içindeki tüm yayınlanmış tarihi eserler.`,
    ogImage: ctx.city.coverImage,
  });
}

export default async function ExplorePage({
  params,
  searchParams,
}: {
  params: Promise<{ city: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { city: cityParam } = await params;
  const sp = await searchParams;
  const ctx = await resolveCityPageContext(cityParam, sp);
  if (!ctx) notFound();
  const { city: cityRecord, lang, defaultLang } = ctx;

  // Sunucu tarafı kategori whitelist'i (DB'den; değer seti icat EDİLMEZ)
  // + öne çıkan eserler (kanonik published sorgu — featuredOnly).
  const [categories, featuredSites] = await Promise.all([
    listPublishedSiteCategories(cityRecord.id),
    listPublishedSites(cityRecord.id, { featuredOnly: true, take: 6 }),
  ]);
  const rawCategory = firstParamValue(sp[CATEGORY_FILTER_PARAM]);
  const activeCategory =
    typeof rawCategory === 'string' && categories.includes(rawCategory)
      ? rawCategory
      : undefined;

  const sites = await listPublishedSites(cityRecord.id, {
    ...(activeCategory ? { category: activeCategory } : {}),
  });

  const basePath = `/${cityRecord.slug}/kesfet`;
  const withLang = (path: string) => languageUrl(path, lang, defaultLang);

  return (
    <main className="app-shell">
      <AppBar
        citySlug={cityRecord.slug}
        lang={lang}
        defaultLang={defaultLang}
        title={lang === 'en' ? 'Explore' : 'Keşfet'}
      />

      <div className="app-shell__body">
        <h1 className="section__title">
          {lang === 'en' ? 'Explore' : 'Keşfet'}
        </h1>

        {/* Öne çıkan eserler — şehir ana sayfası bottom sheet'inden taşındı;
            yalnız published + featured kanonik sorgudan. */}
        <section className="section" aria-labelledby="featured-heading">
          <h2 className="section__title" id="featured-heading">
            {lang === 'en' ? 'Featured sites' : 'Öne çıkan eserler'}
          </h2>
          {featuredSites.length === 0 ? (
            <p className="empty-state">
              {lang === 'en' ? 'No featured sites yet.' : 'Henüz öne çıkan eser yok.'}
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

        {categories.length > 0 ? (
          <nav aria-label={lang === 'en' ? 'Categories' : 'Kategoriler'}>
            <ul className="chip-row">
              <li>
                {activeCategory ? (
                  <Link className="chip" href={withLang(basePath)}>
                    {lang === 'en' ? 'All' : 'Tümü'}
                  </Link>
                ) : (
                  <span className="chip chip--active" aria-current="page">
                    {lang === 'en' ? 'All' : 'Tümü'}
                  </span>
                )}
              </li>
              {categories.map((category) => (
                <li key={category}>
                  {category === activeCategory ? (
                    <span className="chip chip--active" aria-current="page">
                      {category}
                    </span>
                  ) : (
                    <Link
                      className="chip"
                      href={withLang(
                        `${basePath}?${CATEGORY_FILTER_PARAM}=${encodeURIComponent(category)}`,
                      )}
                    >
                      {category}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ) : null}

        {sites.length === 0 ? (
          <p className="empty-state">
            {lang === 'en' ? 'No sites yet.' : 'Henüz eser yok.'}
          </p>
        ) : (
          <ul className="card-list">
            {sites.map((site) => (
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
      </div>

      <CityNav
        citySlug={cityRecord.slug}
        lang={lang}
        defaultLang={defaultLang}
        current="kesfet"
      />
    </main>
  );
}
