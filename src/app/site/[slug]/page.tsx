import { notFound, permanentRedirect } from 'next/navigation';
import { isValidSlugFormat, resolveDefaultCitySlug } from '@/lib/seo/slugs';

/**
 * /site/{slug} — LEGACY redirect (spec §13.8): → /{defaultCity}/eser/{slug}.
 *
 * `/site/` öneki eski URL şemasının kalıntısıdır; kanonik hedef eser
 * detay sayfasıdır. /eser/{slug} ile aynı güvenlik kuralları: hedef yalnız
 * validate edilmiş slug'lardan inşa edilir, query parametreleri hedefi
 * etkileyemez (open redirect YASAK — spec §9.6, §13.8).
 */
export default async function LegacySiteRedirectPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!isValidSlugFormat(slug)) notFound();

  permanentRedirect(`/${resolveDefaultCitySlug()}/eser/${slug}`);
}
