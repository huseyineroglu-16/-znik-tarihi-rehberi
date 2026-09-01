'use client';

import { useId } from 'react';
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
  onCreateRoute,
  citySlug,
  lang,
  defaultLang,
  open,
  onToggle,
  onClose,
  children,
  userRoutesSection,
}: {
  readonly routeTitle: string;
  readonly routeCloseLabel: string;
  readonly routeCreateLabel: string;
  readonly onCreateRoute: () => void;
  readonly citySlug: string;
  readonly lang: LanguageCode;
  readonly defaultLang: LanguageCode;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onClose: () => void;
  readonly children: ReactNode;
  /**
   * "Rotalarım" bölümü (opsiyonel client ReactNode — bellek-içi kullanıcı
   * rotaları; server children akışına DOKUNULMAZ, önünde render edilir).
   */
  readonly userRoutesSection?: ReactNode;
}) {
  const panelId = useId();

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
          onClick: onToggle,
          expanded: open,
          controls: panelId,
        }}
      />

      <RouteOverlayPanel
        panelId={panelId}
        open={open}
        onClose={onClose}
        title={routeTitle}
        closeLabel={routeCloseLabel}
        createLabel={routeCreateLabel}
        onCreateRoute={onCreateRoute}
      >
        {userRoutesSection}
        {children}
      </RouteOverlayPanel>
    </>
  );
}
