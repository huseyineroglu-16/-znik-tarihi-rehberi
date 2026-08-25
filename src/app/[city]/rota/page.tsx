import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { listPublishedRoutes } from '@/lib/api/public-queries';
import { resolveTranslation } from '@/lib/i18n/translations';
import { buildPageMetadata, languageUrl } from '@/lib/seo/page-metadata';
import { resolveCityPageContext } from '@/lib/pages/city-context';
import { AppBar } from '@/components/AppBar';
import { CityNav } from '@/components/CityNav';
import { RouteCard } from '@/components/cards/RouteCard';

/**
 * /{city}/rota — rota listesi (spec §9.2, §13.1).
 * Yalnız published rotalar (kanonik publishedRoutesWhere).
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
  const cityName = resolveTranslation(ctx.city.name, ctx.lang);
  return buildPageMetadata({
    path: `/${ctx.city.slug}/rota`,
    lang: ctx.lang,
    defaultLang: ctx.defaultLang,
    supportedLangs: ctx.city.supportedLangs,
    title: ctx.lang === 'en' ? `Routes in ${cityName}` : `${cityName} rotaları`,
    description:
      ctx.lang === 'en'
        ? `Themed walking, car and bike routes in ${cityName}.`
        : `${cityName} içindeki tema rotaları.`,
    ogImage: ctx.city.coverImage,
  });
}

export default async function RoutesPage({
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

  const routes = await listPublishedRoutes(cityRecord.id);
  const createPath = languageUrl(`/${cityRecord.slug}/rota/olustur`, lang, defaultLang);

  return (
    <main className="app-shell">
      <AppBar
        citySlug={cityRecord.slug}
        lang={lang}
        defaultLang={defaultLang}
        title={lang === 'en' ? 'Routes' : 'Rotalar'}
      />

      <div className="app-shell__body">
        <h1 className="section__title">{lang === 'en' ? 'Routes' : 'Rotalar'}</h1>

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

        <p>
          <Link className="cta" href={createPath}>
            {lang === 'en' ? 'Create your own route' : 'Kendi rotanı oluştur'}
          </Link>
        </p>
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
