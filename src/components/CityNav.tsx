import Link from 'next/link';
import type { LanguageCode } from '@/lib/providers/types';
import { languageUrl } from '@/lib/seo/page-metadata';

/**
 * Şehir içi navigasyon (spec §9.2 public route'ları) — PWA app-shell'in
 * KÜÇÜK alt tab-bar'ı (sticky bottom, ikon + kısa etiket; büyük blok menü
 * YOK). Stiller globals.css `.city-tabs*` altında.
 *
 * href'ler yalnız server-side inşa edilen internal path'lerdir; `lang`
 * query parametresi whitelist'li dil değeridir (open redirect yüzeyi YOK).
 * İkonlar dekoratiftir (aria-hidden) — erişilebilir ad metin etiketidir.
 */

type TabKey =
  | 'home'
  | 'kesfet'
  | 'rota'
  | 'yemek'
  | 'mola'
  | 'koleksiyon'
  | 'indir';

const TAB_ICONS: Readonly<Record<TabKey, string>> = {
  home: '🗺',
  kesfet: '🏛',
  rota: '🧭',
  yemek: '🍽',
  mola: '☕',
  koleksiyon: '★',
  indir: '⬇',
};

export function CityNav({
  citySlug,
  lang,
  defaultLang,
  current,
}: {
  citySlug: string;
  lang: LanguageCode;
  defaultLang: LanguageCode;
  current: TabKey;
}) {
  const items: Array<{ key: TabKey; label: string; path: string }> = [
    { key: 'home', label: 'Şehir', path: `/${citySlug}` },
    { key: 'kesfet', label: 'Keşfet', path: `/${citySlug}/kesfet` },
    { key: 'rota', label: 'Rota', path: `/${citySlug}/rota` },
    { key: 'yemek', label: 'Yemek', path: `/${citySlug}/yemek` },
    { key: 'mola', label: 'Mola', path: `/${citySlug}/mola` },
    { key: 'koleksiyon', label: 'Koleksiyon', path: `/${citySlug}/koleksiyon` },
    { key: 'indir', label: 'İndir', path: `/${citySlug}/indir` },
  ];

  return (
    <nav className="city-tabs" aria-label="Şehir içi gezinme">
      <ul className="city-tabs__list">
        {items.map((item) => {
          const href = languageUrl(item.path, lang, defaultLang);
          const active = item.key === current;
          const inner = (
            <>
              <span className="city-tabs__icon" aria-hidden="true">
                {TAB_ICONS[item.key]}
              </span>
              <span className="city-tabs__label">{item.label}</span>
            </>
          );
          return (
            <li className="city-tabs__item" key={item.key}>
              {active ? (
                <span
                  className="city-tabs__tab city-tabs__tab--active"
                  aria-current="page"
                >
                  {inner}
                </span>
              ) : (
                <Link className="city-tabs__tab" href={href}>
                  {inner}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
