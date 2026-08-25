import { notFound, permanentRedirect } from 'next/navigation';
import { isValidSlugFormat, resolveDefaultCitySlug } from '@/lib/seo/slugs';

/**
 * /eser/{slug} — LEGACY redirect (spec §13.8): → /{defaultCity}/eser/{slug}.
 *
 * İçerik sayfası DEĞİL. Güvenlik (spec §9.6, §13.8):
 *  - Hedef YALNIZCA validate edilmiş slug + server-config varsayılan
 *    şehirden sunucu tarafında inşa edilir (308 permanent redirect).
 *  - Gelen query parametreleri TAMAMEN yok sayılır — ?hedef= vb. parametreler
 *    redirect target'ı etkileyemez → open redirect YASAK.
 *  - Geçersiz slug formatı (traversal/encoded bypass) → 404.
 */
export default async function LegacyEserRedirectPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!isValidSlugFormat(slug)) notFound();

  permanentRedirect(`/${resolveDefaultCitySlug()}/eser/${slug}`);
}
