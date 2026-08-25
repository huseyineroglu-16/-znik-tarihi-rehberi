import Link from 'next/link';
import type { LanguageCode } from '@/lib/providers/types';
import { resolveTranslation } from '@/lib/i18n/translations';
import { languageUrl } from '@/lib/seo/page-metadata';
import type { PublicSiteListItem } from '@/lib/api/public-queries';
import { CdnImage } from '@/components/CdnImage';

/**
 * Eser kartı — liste yüzeyleri (şehir ana sayfası, keşfet).
 * Tüm metin alanları resolveTranslation çıktısıdır ve React default
 * escaping ile encode edilir (spec §21.4 — translation alanı XSS'i render'da
 * encode edilir). Görsel yalnız CDN allowlist'ten (CdnImage).
 */
export function SiteCard({
  site,
  citySlug,
  lang,
  defaultLang,
}: {
  site: PublicSiteListItem;
  citySlug: string;
  lang: LanguageCode;
  defaultLang: LanguageCode;
}) {
  const name = resolveTranslation(site.name, lang);
  const description = resolveTranslation(site.shortDescription, lang);
  const path = `/${citySlug}/eser/${site.slug}`;

  return (
    <article className="card site-card">
      {site.coverImage ? (
        <div className="card__media">
          <CdnImage
            src={site.coverImage}
            alt={name || site.slug}
            width={400}
            height={260}
          />
        </div>
      ) : null}
      <div className="card__body">
        <h3 className="card__title">
          <Link href={languageUrl(path, lang, defaultLang)}>{name || site.slug}</Link>
        </h3>
        {description ? <p className="card__text">{description}</p> : null}
        {site.periods.length > 0 ? (
          <p className="card__meta periods">
            {site.periods.map((period) => (
              <span className="badge" key={period}>
                {period}
              </span>
            ))}
          </p>
        ) : null}
      </div>
    </article>
  );
}
