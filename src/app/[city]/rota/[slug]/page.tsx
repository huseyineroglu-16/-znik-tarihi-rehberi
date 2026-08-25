import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import {
  findPublishedRouteBySlug,
  type PublicCityRecord,
  type PublicRouteDetail,
} from '@/lib/api/public-queries';
import { getCityMapData } from '@/lib/map/city-map-data';
import type { LanguageCode } from '@/lib/providers/types';
import { resolveTranslation } from '@/lib/i18n/translations';
import { isValidCitySlug, isValidRouteSlug } from '@/lib/seo/slugs';
import { buildPageMetadata, languageUrl } from '@/lib/seo/page-metadata';
import { canonicalOriginOrNull } from '@/lib/seo/site-url';
import { buildTouristTripJsonLd } from '@/lib/seo/json-ld';
import { resolveCityPageContext } from '@/lib/pages/city-context';
import { AppBar } from '@/components/AppBar';
import { CityNav } from '@/components/CityNav';
import { JsonLd } from '@/components/JsonLd';
import { MapSlot } from '@/components/slots/MapSlot';
import { transportLabel } from '@/components/cards/RouteCard';

/**
 * /{city}/rota/{slug} — rota detayı (spec §9.2, §13.1).
 *
 * Güvenlik: routeSlug format + rezerve slug reddi (`olustur` — statik segment
 * önceliğine GÜVENİLMEZ); published rota DB kontrolü → draft 404. Duraklar
 * yalnız published hedef varlıklardan inşa edilir (public-queries kanonik
 * filtre). Transport etiketi sabit whitelist eşlemedir (spec §7.10).
 */

interface PageProps {
  params: Promise<{ city: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function resolveRoutePage(
  cityParam: string,
  slugParam: string,
  searchParams: Record<string, string | string[] | undefined> | undefined,
): Promise<{
  city: PublicCityRecord;
  lang: LanguageCode;
  defaultLang: LanguageCode;
  route: PublicRouteDetail;
} | null> {
  if (!isValidCitySlug(cityParam) || !isValidRouteSlug(slugParam)) return null;
  const ctx = await resolveCityPageContext(cityParam, searchParams);
  if (!ctx) return null;
  const route = await findPublishedRouteBySlug(ctx.city.id, slugParam);
  if (!route) return null;
  return { city: ctx.city, lang: ctx.lang, defaultLang: ctx.defaultLang, route };
}

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { city, slug } = await params;
  const resolved = await resolveRoutePage(city, slug, await searchParams);
  if (!resolved) return {};
  const { city: cityRecord, lang, defaultLang, route } = resolved;
  const name = resolveTranslation(route.name, lang);
  const description = resolveTranslation(route.description, lang);
  return buildPageMetadata({
    path: `/${cityRecord.slug}/rota/${route.slug}`,
    lang,
    defaultLang,
    supportedLangs: cityRecord.supportedLangs,
    title: name || route.slug,
    ...(description ? { description } : {}),
    ogImage: cityRecord.coverImage,
  });
}

export default async function RouteDetailPage({ params, searchParams }: PageProps) {
  const { city, slug } = await params;
  const resolved = await resolveRoutePage(city, slug, await searchParams);
  if (!resolved) notFound();
  const { city: cityRecord, lang, defaultLang, route } = resolved;

  // Faz 6: rota haritası verisi (map-3d-pwa yardımcısı — published-only)
  const mapData = await getCityMapData(cityRecord.slug, lang);

  const name = resolveTranslation(route.name, lang) || route.slug;
  const description = resolveTranslation(route.description, lang);
  const canonicalPath = `/${cityRecord.slug}/rota/${route.slug}`;
  const origin = canonicalOriginOrNull();

  const jsonLd = buildTouristTripJsonLd({
    name,
    ...(description ? { description } : {}),
    url: origin ? `${origin}${canonicalPath}` : canonicalPath,
    stops: route.stops.map((stop) => ({
      name:
        resolveTranslation(stop.site?.name ?? stop.place?.name ?? stop.photoPoint?.name ?? {}, lang) ||
        (lang === 'en' ? `Stop ${stop.order}` : `Durak ${stop.order}`),
      ...(stop.site
        ? {
            url: origin
              ? `${origin}${languageUrl(`/${cityRecord.slug}/eser/${stop.site.slug}`, lang, defaultLang)}`
              : languageUrl(`/${cityRecord.slug}/eser/${stop.site.slug}`, lang, defaultLang),
          }
        : {}),
    })),
  });

  return (
    <main className="app-shell">
      <JsonLd data={jsonLd} />
      <AppBar
        citySlug={cityRecord.slug}
        lang={lang}
        defaultLang={defaultLang}
        title={name}
      />

      <div className="app-shell__body">
        <header className="section">
          <h1 className="section__title">{name}</h1>
          <p className="card__meta">
            <span className="badge">{transportLabel(route.transport, lang)}</span>
            {route.durationMin != null ? (
              <span className="badge">~{route.durationMin} dk</span>
            ) : null}
            {route.theme ? <span className="badge">{route.theme}</span> : null}
            {route.difficulty ? (
              <span className="badge">{route.difficulty}</span>
            ) : null}
            {route.accessible ? <span className="badge">♿</span> : null}
          </p>
        </header>

        {description ? <p>{description}</p> : null}

        <section
          className="site-section"
          aria-label={lang === 'en' ? 'Stops' : 'Duraklar'}
        >
          <h2>{lang === 'en' ? 'Stops' : 'Duraklar'}</h2>
          {route.stops.length === 0 ? (
            <p className="empty-state">
              {lang === 'en' ? 'No stops.' : 'Durak yok.'}
            </p>
          ) : (
            <ol className="stop-list">
              {route.stops.map((stop) => {
                const stopName = resolveTranslation(
                  stop.site?.name ?? stop.place?.name ?? stop.photoPoint?.name ?? {},
                  lang,
                );
                const note = resolveTranslation(stop.note, lang);
                return (
                  <li key={stop.order} value={stop.order}>
                    {stop.site ? (
                      <Link
                        href={languageUrl(
                          `/${cityRecord.slug}/eser/${stop.site.slug}`,
                          lang,
                          defaultLang,
                        )}
                      >
                        {stopName || stop.site.slug}
                      </Link>
                    ) : (
                      <span>{stopName || (lang === 'en' ? `Stop ${stop.order}` : `Durak ${stop.order}`)}</span>
                    )}
                    {stop.visitTimeMin != null ? <span> (~{stop.visitTimeMin} dk)</span> : null}
                    {note ? <p>{note}</p> : null}
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* Faz 6: rota haritası MapProvider arkasında (map-3d-pwa) */}
        <MapSlot
          citySlug={cityRecord.slug}
          centerLat={cityRecord.centerLat}
          centerLng={cityRecord.centerLng}
          defaultZoom={cityRecord.defaultZoom}
          label={lang === 'en' ? 'Route map' : 'Rota haritası'}
          lang={lang}
          markers={mapData.markers}
          models={mapData.models}
        />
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
