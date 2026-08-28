import Link from 'next/link';
import type { LanguageCode } from '@/lib/providers/types';
import { languageUrl } from '@/lib/seo/page-metadata';

/**
 * CityQuickActions — Şehir sayfalarında sağ üstte yüzen hızlı eylem butonları
 * (★ Koleksiyon, ⬇ İndir). Cam efektli, pill görünümlü butonlar.
 */
export function CityQuickActions({
  citySlug,
  lang,
  defaultLang,
}: {
  citySlug: string;
  lang: LanguageCode;
  defaultLang: LanguageCode;
}) {
  const collectionHref = languageUrl(
    `/${citySlug}/koleksiyon`,
    lang,
    defaultLang,
  );
  const downloadHref = languageUrl(`/${citySlug}/indir`, lang, defaultLang);
  const collectionLabel = lang === 'en' ? 'Collection' : 'Koleksiyon';
  const downloadLabel = lang === 'en' ? 'Download' : 'İndir';

  return (
    <nav
      className="city-top-actions"
      aria-label={lang === 'en' ? 'Quick actions' : 'Hızlı eylemler'}
    >
      <Link
        className="city-top-actions__btn"
        href={collectionHref}
        title={collectionLabel}
      >
        <span className="city-top-actions__icon" aria-hidden="true">
          ★
        </span>
        <span className="city-top-actions__label">{collectionLabel}</span>
      </Link>
      <Link
        className="city-top-actions__btn"
        href={downloadHref}
        title={downloadLabel}
      >
        <span className="city-top-actions__icon" aria-hidden="true">
          ⬇
        </span>
        <span className="city-top-actions__label">{downloadLabel}</span>
      </Link>
    </nav>
  );
}
