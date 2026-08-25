import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { resolveCityPageContext } from '@/lib/pages/city-context';
import {
  placeListMetadata,
  PlaceListView,
} from '@/components/PlaceListView';

/**
 * /{city}/mola — mola noktaları (spec §9.2, §13.1; kategoriler §12.2).
 * Sponsorlu sonuçlar Faz 8'de server-side boost + ZORUNLU etiketle gelir
 * (spec §12.9); bu fazda yalnız organik published mekanlar.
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
  return placeListMetadata(ctx.city, ctx.lang, ctx.defaultLang, 'break');
}

export default async function BreakPage({
  params,
  searchParams,
}: {
  params: Promise<{ city: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { city: cityParam } = await params;
  const ctx = await resolveCityPageContext(cityParam, await searchParams);
  if (!ctx) notFound();
  return (
    <PlaceListView
      city={ctx.city}
      lang={ctx.lang}
      defaultLang={ctx.defaultLang}
      kind="break"
    />
  );
}
