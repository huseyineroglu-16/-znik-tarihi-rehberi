'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import type { LanguageCode, MapStyleId } from '@/lib/providers/types';
import { languageUrl } from '@/lib/seo/page-metadata';
import { getCurrentStyle, setStyle, subscribeStyle } from '@/lib/map/style-store';

/**
 * CityQuickActions — Şehir sayfalarında sağ üstte yüzen hızlı eylem butonları
 * (★ Koleksiyon, ⬇ İndir, 🗺️ Stil menüsü). Cam efektli, pill görünümlü butonlar.
 *
 * Stil butonu: tıklandığında Gündüz/Uydu/Gece seçenekli bir dropdown menü açar;
 * dışarı tıklandığında kapanır.
 */

interface StyleOption {
  id: MapStyleId;
  icon: string;
  labelTr: string;
  labelEn: string;
}

const STYLE_OPTIONS: StyleOption[] = [
  { id: 'standard', icon: '🗺️', labelTr: 'Gündüz', labelEn: 'Day' },
  { id: 'satellite', icon: '🛰️', labelTr: 'Uydu', labelEn: 'Satellite' },
  { id: 'night', icon: '🌙', labelTr: 'Gece', labelEn: 'Night' },
];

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

  // Dropdown state
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  // Mevcut stile abone ol (SSR snapshot: 'standard')
  const currentStyle = useSyncExternalStore(
    subscribeStyle,
    getCurrentStyle,
    (): MapStyleId => 'standard',
  );

  // Dropdown'u dışarı tıklandığında kapat
  useEffect(() => {
    if (!menuOpen) return;
    function handleClick(e: MouseEvent) {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    }
    // Hemen tıklama — açılır açılmaz kapanmasın; timer cleanup'ta iptal edilir.
    const timerId = setTimeout(() => document.addEventListener('click', handleClick), 0);
    return () => {
      clearTimeout(timerId);
      document.removeEventListener('click', handleClick);
    };
  }, [menuOpen]);

  const toggleMenu = useCallback(() => {
    setMenuOpen((prev) => !prev);
  }, []);

  const selectStyle = useCallback((id: MapStyleId) => {
    setStyle(id);
    setMenuOpen(false);
  }, []);

  const activeIcon = STYLE_OPTIONS.find((o) => o.id === currentStyle)?.icon ?? '🗺️';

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

      {/* Harita stili dropdown — İndir butonunun altında */}
      <div className="city-style-dropdown">
        <button
          ref={buttonRef}
          type="button"
          className="city-top-actions__btn city-top-actions__style-btn"
          onClick={toggleMenu}
          {...(menuOpen ? { 'aria-expanded': 'true' as const } : {})}
          aria-haspopup="true"
          aria-label={
            lang === 'en' ? 'Map style' : 'Harita stili'
          }
        >
          <span className="city-top-actions__icon" aria-hidden="true">
            {activeIcon}
          </span>
          <span className="city-top-actions__label">
            {lang === 'en' ? 'Style' : 'Stil'}
          </span>
        </button>

        {menuOpen && (
          <div
            ref={menuRef}
            className="city-style-dropdown__menu"
            role="menu"
            aria-label={lang === 'en' ? 'Select map style' : 'Harita stili seçin'}
          >
            {STYLE_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`city-style-dropdown__item${option.id === currentStyle ? ' city-style-dropdown__item--active' : ''}`}
                role="menuitemradio"
                aria-checked={option.id === currentStyle}
                onClick={() => selectStyle(option.id)}
              >
                <span className="city-style-dropdown__item-icon" aria-hidden="true">
                  {option.icon}
                </span>
                <span className="city-style-dropdown__item-label">
                  {lang === 'en' ? option.labelEn : option.labelTr}
                </span>
                {option.id === currentStyle && (
                  <span className="city-style-dropdown__item-check" aria-hidden="true">
                    ✓
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </nav>
  );
}