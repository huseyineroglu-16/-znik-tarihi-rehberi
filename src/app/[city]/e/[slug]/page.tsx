import { notFound, permanentRedirect } from 'next/navigation';
import { isValidCitySlug, isValidSlugFormat } from '@/lib/seo/slugs';

/**
 * /{city}/e/{slug} — TÜRETİLMİŞ QR kısa yolu (spec §13.8).
 *
 * İçerik sayfası DEĞİL; yalnızca redirect → /{city}/eser/{slug}?src=qr.
 * Redirect hedefi YALNIZCA validate edilmiş slug'lardan inşa edilir;
 * query parametresi hedefi manipüle edemez — open redirect YASAK
 * (spec §9.6, §13.8). Sahiplik: seo-multicity.
 */
export default async function QrShortUrlPage({
  params,
}: {
  params: Promise<{ city: string; slug: string }>;
}) {
  const { city, slug } = await params;
  if (!isValidCitySlug(city)) notFound();
  if (!isValidSlugFormat(slug)) notFound();

  permanentRedirect(`/${city}/eser/${slug}?src=qr`);
}
