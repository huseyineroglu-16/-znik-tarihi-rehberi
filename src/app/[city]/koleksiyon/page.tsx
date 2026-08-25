import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { buildPageMetadata } from '@/lib/seo/page-metadata';
import { resolveCityPageContext } from '@/lib/pages/city-context';
import { AppBar } from '@/components/AppBar';
import { CityNav } from '@/components/CityNav';
import { CollectionPanel } from '@/components/collection/CollectionPanel';

/**
 * /{city}/koleksiyon — favoriler/rozetler (spec §9.2, §13.1; §7.11, §14.4).
 *
 * FAZ 5 KISITI (bilinçli): Gerçek koleksiyon durumu anonim `anonymousId`
 * (UUID) ile client-side tutulur ve StorageProvider soyutlaması arkasında
 * saklanır (spec §15.2) — entegrasyon Faz 6'da (map-3d-pwa StorageProvider).
 * localStorage'da ASLA secret tutulmaz (spec §14.4); bu sayfada şimdilik
 * yalnız açıklama + yuva gösterilir. Server'a güvenlik gerektiren hiçbir
 * koleksiyon verisi gönderilmez.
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
    path: `/${ctx.city.slug}/koleksiyon`,
    lang: ctx.lang,
    defaultLang: ctx.defaultLang,
    supportedLangs: ctx.city.supportedLangs,
    title: ctx.lang === 'en' ? 'Collection' : 'Koleksiyon',
    description:
      ctx.lang === 'en'
        ? 'Your favorites and badges (stored anonymously on your device).'
        : 'Favorilerin ve rozetlerin (cihazında anonim saklanır).',
  });
}

export default async function CollectionPage({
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
        title={lang === 'en' ? 'Collection' : 'Koleksiyon'}
      />

      <div className="app-shell__body">
        <h1 className="section__title">
          {lang === 'en' ? 'Collection' : 'Koleksiyon'}
        </h1>

        {/* Faz 6: favoriler/rozetler StorageProvider arkasında, anonymousId
            (UUID) client-side türetilir; localStorage'da secret YOK (spec
            §14.4, §7.11). Sunucu ilerlemesi /api/progress üzerinden anonim
            olarak senkronize edilebilir. */}
        <section
          aria-label={lang === 'en' ? 'Favorites and badges' : 'Favoriler ve rozetler'}
          data-collection-slot={cityRecord.slug}
          className="collection-placeholder"
        >
          <CollectionPanel citySlug={cityRecord.slug} lang={lang} />
        </section>
      </div>

      <CityNav
        citySlug={cityRecord.slug}
        lang={lang}
        defaultLang={defaultLang}
        current="koleksiyon"
      />
    </main>
  );
}
