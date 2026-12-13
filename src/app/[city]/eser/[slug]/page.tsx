import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  findPublishedSiteBySlug,
  type PublicCityRecord,
  type PublicSiteDetail,
} from '@/lib/api/public-queries';
import type { LanguageCode } from '@/lib/providers/types';
import { resolveTranslation } from '@/lib/i18n/translations';
import { isValidCitySlug, isValidSlugFormat } from '@/lib/seo/slugs';
import { buildPageMetadata } from '@/lib/seo/page-metadata';
import { canonicalOriginOrNull } from '@/lib/seo/site-url';
import { filterAllowedCdnUrls, isAllowedCdnUrl } from '@/lib/seo/cdn-assets';
import { isValidSha256Checksum } from '@/lib/upload/checksum';
import { buildTouristAttractionJsonLd } from '@/lib/seo/json-ld';
import { resolveCityPageContext } from '@/lib/pages/city-context';
import { AppBar } from '@/components/AppBar';
import { CityNav } from '@/components/CityNav';
import { CdnImage } from '@/components/CdnImage';
import { JsonLd } from '@/components/JsonLd';
import { AudioSlot } from '@/components/slots/AudioSlot';
import { Model3DSlot } from '@/components/slots/Model3DSlot';
import { StarRatingClient } from '@/components/StarRatingClient';

/**
 * /{city}/eser/{slug} — eser detay sayfası (spec §9.2, §13.1).
 *
 * Güvenlik:
 *  - Slug'lar server-side validate (seo/slugs); published site + published
 *    şehir DB kontrolü — draft/unpublished URL tahminiyle ERİŞİLEMEZ → 404.
 *  - Translation alanları resolveTranslation + React default escaping ile
 *    render edilir (spec §21.4 — XSS encode).
 *  - Gallery/coverImage YALNIZ CDN allowlist URL'ler (spec §13.7/§9.1).
 *  - JSON-LD yalnız sanitized DB verisinden, escape'li (spec §13.6).
 *  - Ses/3D yuvaları Faz 6 boundary — provider arkasında.
 */

interface PageProps {
  params: Promise<{ city: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

interface ResolvedSitePage {
  city: PublicCityRecord;
  lang: LanguageCode;
  defaultLang: LanguageCode;
  site: PublicSiteDetail;
}

async function resolveSite(
  cityParam: string,
  slugParam: string,
  searchParams?: Record<string, string | string[] | undefined>,
): Promise<ResolvedSitePage | null> {
  if (!isValidCitySlug(cityParam) || !isValidSlugFormat(slugParam)) return null;
  const ctx = await resolveCityPageContext(cityParam, searchParams);
  if (!ctx) return null;
  const site = await findPublishedSiteBySlug(ctx.city.id, slugParam);
  if (!site) return null;
  return { city: ctx.city, lang: ctx.lang, defaultLang: ctx.defaultLang, site };
}

export async function generateMetadata({
  params,
  searchParams,
}: PageProps): Promise<Metadata> {
  const { city, slug } = await params;
  if (!isValidCitySlug(city) || !isValidSlugFormat(slug)) return {};
  const ctx = await resolveCityPageContext(city, await searchParams);
  if (!ctx) return {};
  const site = await findPublishedSiteBySlug(ctx.city.id, slug);
  if (!site) return {};

  const name = resolveTranslation(site.name, ctx.lang);
  const title = site.metaTitle?.trim() ? site.metaTitle : name;
  const description = site.metaDescription?.trim()
    ? site.metaDescription
    : resolveTranslation(site.shortDescription, ctx.lang);

  return buildPageMetadata({
    path: `/${ctx.city.slug}/eser/${site.slug}`,
    lang: ctx.lang,
    defaultLang: ctx.defaultLang,
    supportedLangs: ctx.city.supportedLangs,
    title: title || site.slug,
    ...(description ? { description } : {}),
    ogImage: site.coverImage,
  });
}

export default async function SiteDetailPage({ params, searchParams }: PageProps) {
  const { city, slug } = await params;
  const resolved = await resolveSite(city, slug, await searchParams);
  if (!resolved) notFound();
  const { city: cityRecord, lang, defaultLang } = resolved;
  const site = resolved.site;

  const name = resolveTranslation(site.name, lang) || site.slug;
  const shortDescription = resolveTranslation(site.shortDescription, lang);
  const longDescription = resolveTranslation(site.longDescription, lang);
  const story = resolveTranslation(site.story, lang);
  const childDescription = resolveTranslation(site.childDescription, lang);
  // openingHours/ticket alan biçimi içerik ekibiyle netleşene kadar YALNIZ
  // translations-şeklinde veri render edilir; değilse hiç gösterilmez.
  const openingHours = resolveTranslation(site.openingHours, lang);
  const ticket = resolveTranslation(site.ticket, lang);

  const gallery = filterAllowedCdnUrls(site.gallery);
  const coverImage = isAllowedCdnUrl(site.coverImage) ? site.coverImage : null;
  const canonicalPath = `/${cityRecord.slug}/eser/${site.slug}`;
  const origin = canonicalOriginOrNull();

  const jsonLd = buildTouristAttractionJsonLd({
    name,
    ...(shortDescription ? { description: shortDescription } : {}),
    url: origin ? `${origin}${canonicalPath}` : canonicalPath,
    image: coverImage,
    lat: site.lat,
    lng: site.lng,
    address: site.address,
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
        {coverImage ? (
          <figure className="site-hero">
            <CdnImage src={coverImage} alt={name} width={960} height={540} priority />
          </figure>
        ) : null}

        <header className="section site-header">
          <h1 className="section__title">{name}</h1>
          <p className="site-header__kicker">
            <span className="badge">{site.category}</span>
            {site.periods.map((period) => (
              <span className="badge" key={period}>
                {period}
              </span>
            ))}
          </p>
          {site.alternativeNames.length > 0 ? (
            <p className="card__meta">{site.alternativeNames.join(' · ')}</p>
          ) : null}
        </header>

        {shortDescription ? <p>{shortDescription}</p> : null}
        {longDescription ? <p>{longDescription}</p> : null}
        {story ? (
          <section
            className="site-section"
            aria-label={lang === 'en' ? 'Story' : 'Hikâye'}
          >
            <h2>{lang === 'en' ? 'Story' : 'Hikâye'}</h2>
            <p>{story}</p>
          </section>
        ) : null}
        {childDescription ? (
          <details className="details-card">
            <summary>{lang === 'en' ? 'For children' : 'Çocuklar için'}</summary>
            <p>{childDescription}</p>
          </details>
        ) : null}

        <section
          className="site-section"
          aria-label={lang === 'en' ? 'Visit info' : 'Ziyaret bilgileri'}
        >
          <h2>{lang === 'en' ? 'Visit info' : 'Ziyaret bilgileri'}</h2>
          <ul className="site-facts">
            {site.address ? <li>{site.address}</li> : null}
            {site.visitDurationMin != null ? (
              <li>
                {lang === 'en' ? 'Suggested duration' : 'Önerilen süre'}: ~
                {site.visitDurationMin} dk
              </li>
            ) : null}
            {openingHours ? (
              <li>
                {lang === 'en' ? 'Opening hours' : 'Açık saatler'}: {openingHours}
              </li>
            ) : null}
            {ticket ? (
              <li>{lang === 'en' ? 'Ticket' : 'Bilet'}: {ticket}</li>
            ) : null}
          </ul>
        </section>

        {gallery.length > 0 ? (
          <section
            className="site-section"
            aria-label={lang === 'en' ? 'Gallery' : 'Galeri'}
          >
            <h2>{lang === 'en' ? 'Gallery' : 'Galeri'}</h2>
            <ul className="gallery-rail">
              {gallery.map((image) => (
                <li key={image}>
                  <CdnImage src={image} alt={name} width={400} height={260} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* Faz 6: ses/3D yuvaları provider arkasında (map-3d-pwa) —
            URL'ler CDN allowlist filtresinden geçer (savunma derinliği). */}
        <AudioSlot
          trackCount={site.audios.length}
          lang={lang}
          tracks={site.audios
            .filter((audio) => isAllowedCdnUrl(audio.url))
            .map((audio) => ({
              id: audio.id,
              url: audio.url as `https://${string}`,
              lang: audio.lang === 'en' ? ('en' as const) : ('tr' as const),
              durationSec: audio.durationSec,
              title: resolveTranslation(audio.title, lang) || audio.id,
              ...(audio.transcript
                ? { transcript: resolveTranslation(audio.transcript, lang) }
                : {}),
            }))}
        />
        <Model3DSlot
          modelCount={site.models.length}
          lang={lang}
          models={site.models
            .filter(
              (model) =>
                isAllowedCdnUrl(model.glbUrl) &&
                isAllowedCdnUrl(model.posterUrl) &&
                isValidSha256Checksum(model.fileChecksum),
            )
            .map((model) => ({
              id: model.id,
              name: resolveTranslation(model.name, lang) || model.id,
              glbUrl: model.glbUrl,
              posterUrl: model.posterUrl,
              fileChecksum: model.fileChecksum,
              ...(isValidSha256Checksum(model.posterFileChecksum)
                ? { posterFileChecksum: model.posterFileChecksum }
                : {}),
              ...(model.lowGlbUrl && model.lowModelFileChecksum
                ? {
                    lowGlbUrl: model.lowGlbUrl,
                    lowModelFileChecksum: model.lowModelFileChecksum,
                  }
                : {}),
            }))}
        />
        <section className="site-section" aria-label={lang === 'en' ? 'Ratings' : 'Puanlar'}>
          <h2>{lang === 'en' ? 'Rate this site' : 'Bu eseri puanla'}</h2>
          <StarRatingClient
            citySlug={cityRecord.slug}
            siteSlug={site.slug}
            initialAverage={site.ratingAverage}
            initialCount={site.ratingCount}
            lang={lang}
          />
        </section>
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
