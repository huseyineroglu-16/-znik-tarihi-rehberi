'use client';

import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

/**
 * RouteOverlayPanel — harita üzerinde açılan rota overlay kartının PANEL
 * kısmı (spec §9.2; alttaki Rota butonunun hemen üzerinden açılan kart).
 *
 * Kontrollü bileşendir: açma/kapama state'i ve tetikleyicisi CityNav'da
 * sahibi olan RoutesOverlaySection'da yaşar.
 *
 *  - Panel içeriği (published rota listesi) server'da render edilir ve
 *    `children` olarak geçilir — veri client'ta yeniden çekilmez, yeni API
 *    YOK; panel yalnız aç/kapa etkileşimi için client'tır.
 *  - Disclosure pattern: tetikleyici `aria-expanded` + `aria-controls`
 *    (panelId) taşır; kapalıyken içerik DOM'da kalır ama `hidden` ile
 *    gizlidir (harita erişilebilir kalır, `aria-modal` kullanılmaz).
 *  - Kapatma: X düğmesi, Escape ve panel dışına (backdrop) dokunma →
 *    `onClose`. Açılınca kapat düğmesine gider.
 *  - `createHref` server'da languageUrl ile inşa edilir (whitelist'li
 *    dil parametresi; open-redirect yüzeyi yok — Link iç path).
 */

export function RouteOverlayPanel({
  panelId,
  open,
  onClose,
  title,
  closeLabel,
  createLabel,
  onCreateRoute,
  children,
}: {
  readonly panelId: string;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly closeLabel: string;
  readonly createLabel: string;
  readonly onCreateRoute: () => void;
  readonly children: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <>
      {/* Panel açıkken haritaya/bottom sheet'e dokunuş paneli kapatır.
          Backdrop yalnız açıkken render edilir (SSR'da yok). */}
      {open ? (
        <div
          className="route-overlay-backdrop"
          aria-hidden="true"
          onClick={onClose}
        />
      ) : null}

      {/* İçerik DOM'da kalır (SSR + JS'siz güvenli kapalı durum);
          `hidden` attribute görünürlüğü kapatır. */}
      <div
        id={panelId}
        className="route-overlay"
        hidden={!open}
        aria-label={title}
      >
        <div className="route-overlay__header">
          <h2 className="route-overlay__title">{title}</h2>
          <button
            ref={closeRef}
            type="button"
            className="route-overlay__close"
            aria-label={closeLabel}
            onClick={onClose}
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>
        <div className="route-overlay__body">{children}</div>
        <div className="route-overlay__footer">
          <button type="button" className="cta route-overlay__cta" onClick={onCreateRoute} aria-haspopup="dialog">{createLabel}</button>
        </div>
      </div>
    </>
  );
}
