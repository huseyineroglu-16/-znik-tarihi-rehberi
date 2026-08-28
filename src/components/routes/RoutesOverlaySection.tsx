'use client';

import { useCallback, useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { LanguageCode } from '@/lib/providers/types';
import { CityNav } from '@/components/CityNav';
import { RouteOverlayPanel } from '@/components/routes/RouteOverlayPanel';

/**
 * RoutesOverlaySection — şehir ana sayfasında rota overlay kartının SAHİBİ
 * (spec §9.2).
 *
 * - CityNav "Rota" sekmesi paneli açar/kapar (tek `open` state). Sayfa SERVER
 *   component kalır: panel içeriği (published rota listesi) `children` olarak
 *   server'da render edilir — veri client'ta çekilmez, yeni API YOK.
 * - Tetikleyici `aria-expanded` + `aria-controls` (panelId) taşır.
 * - Yüzeyler (tab-bar, panel) sabit pozisyonludur; bu bileşenin ağaçtaki yeri
 *   görsel yerleşimi değiştirmez.
 */

export function RoutesOverlaySection({
  routeTitle,
  routeCloseLabel,
  routeCreateLabel,
  routeCreateHref,
  citySlug,
  lang,
  defaultLang,
  children,
}: {
  readonly routeTitle: string;
  readonly routeCloseLabel: string;
  readonly routeCreateLabel: string;
  readonly routeCreateHref: string;
  readonly citySlug: string;
  readonly lang: LanguageCode;
  readonly defaultLang: LanguageCode;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  const closePanel = useCallback(() => {
    setOpen(false);
  }, []);

  const togglePanel = useCallback(() => {
    setOpen((prev) => !prev);
  }, []);

  return (
    <>
      {/* Alt yüzen dock: "Rota" sekmesi Link değil BUTON — aynı paneli açar
          (yalnız şehir ana sayfasında; diğer sayfalarda /rota Link'i). */}
      <CityNav
        citySlug={citySlug}
        lang={lang}
        defaultLang={defaultLang}
        current="home"
        routeTrigger={{
          onClick: togglePanel,
          expanded: open,
          controls: panelId,
        }}
      />

      <RouteOverlayPanel
        panelId={panelId}
        open={open}
        onClose={closePanel}
        title={routeTitle}
        closeLabel={routeCloseLabel}
        createLabel={routeCreateLabel}
        createHref={routeCreateHref}
      >
        {children}
      </RouteOverlayPanel>
    </>
  );
}
