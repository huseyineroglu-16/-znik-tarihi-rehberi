import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { buildPageMetadata } from '@/lib/seo/page-metadata';
import { resolveCityPageContext } from '@/lib/pages/city-context';
import { AppBar } from '@/components/AppBar';
import { CityNav } from '@/components/CityNav';
import { OfflinePackagesSlot } from '@/components/slots/OfflinePackagesSlot';

/**
 * /{city}/indir — offline paketler (spec §9.2, §13.1; §14.3).
 *
 * Faz 6'da map-3d-pwa offline paket manifest'lerini (versiyon + SHA-256
 * checksum) bu yuvaya bağlar; aktivasyon öncesi checksum doğrulaması
 * ZORUNLU (spec §14.3). Bu fazda açıklama + yuva.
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
    path: `/${ctx.city.slug}/indir`,
    lang: ctx.lang,
    defaultLang: ctx.defaultLang,
    supportedLangs: ctx.city.supportedLangs,
    title: ctx.lang === 'en' ? 'Offline download' : 'Çevrimdışı indir',
    description:
      ctx.lang === 'en'
        ? 'Download city content packages for offline use (checksum-verified).'
        : 'Şehir içeriğini çevrimdışı kullanım için indir (checksum doğrulamalı).',
  });
}

export default async function DownloadPage({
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

  return (
    <main className="app-shell">
      <AppBar
        citySlug={cityRecord.slug}
        lang={lang}
        defaultLang={defaultLang}
        title={lang === 'en' ? 'Offline download' : 'Çevrimdışı indir'}
      />

      <div className="app-shell__body">
        <h1 className="section__title">
          {lang === 'en' ? 'Offline download' : 'Çevrimdışı indir'}
        </h1>

        <p>
          {lang === 'en'
            ? 'Download this city’s content (sites, routes and audio) as versioned offline packages over HTTPS. Every package is verified with a SHA-256 checksum before activation; corrupted packages are rejected.'
            : 'Bu şehrin içeriğini (eserler, rotalar ve sesler) versiyonlu offline paketler olarak HTTPS üzerinden indir. Her paket aktivasyon öncesi SHA-256 checksum ile doğrulanır; bozuk paket reddedilir.'}
        </p>

        <OfflinePackagesSlot citySlug={cityRecord.slug} lang={lang} />
      </div>

      <CityNav
        citySlug={cityRecord.slug}
        lang={lang}
        defaultLang={defaultLang}
        current="indir"
      />
    </main>
  );
}
