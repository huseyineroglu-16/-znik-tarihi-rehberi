import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { RoutesOverlaySection } from '@/components/routes/RoutesOverlaySection';

/**
 * RoutesOverlaySection — şehir ana sayfası rota overlay kartının sahibi
 * (spec §9.2).
 *
 * SSR (kapalı başlangıç durumu) işaretlemesi:
 *  - Tetikleyici (CityNav "Rota" sekmesi) butondur (Link değil; sayfa değişmez)
 *    ve paneli işaret eder: aria-expanded + aria-controls → panel id eşleşmesi.
 *  - Quick actions markup'ı yoktur.
 *  - CityNav'da `/rota` Link'i YOK (butona dönüşür); diğer sekmeler Link
 *    kalır.
 *  - Panel içeriği DOM'da (published rota listesi children olarak) ama
 *    `hidden` ile kapalı; "Kendi Rotanı Oluştur" CTA'sı panel içinde.
 *  - Kapat düğmesi erişilebilir ada sahip; backdrop kapalıyken render
 *    edilmez.
 */

const PROPS = {
  routeTitle: 'Rotalar',
  routeCloseLabel: 'Rota panelini kapat',
  routeCreateLabel: 'Kendi rotanı oluştur',
  citySlug: 'iznik',
  lang: 'tr' as const,
  defaultLang: 'tr' as const,
  open: false,
  onToggle: vi.fn(),
  onClose: vi.fn(),
  onCreateRoute: vi.fn(),
};

function renderSection(children: string) {
  return renderToStaticMarkup(
    createElement(RoutesOverlaySection, { ...PROPS, children }),
  );
}

describe('RoutesOverlaySection — SSR (kapalı başlangıç)', () => {
  it('CityNav "Rota" sekmesi butondur ve paneli işaret eder (aria senkron)', () => {
    const html = renderSection('Rota 1');
    // Quick-action artık yok
    expect(html).not.toContain('quick-actions');
    // CityNav "Rota" sekmesi butondur — /rota Link'i YOK
    expect(html).toMatch(
      /<button[^>]*class="city-tabs__tab"[^>]*aria-expanded="false"[^>]*>/,
    );
    expect(html).not.toContain('href="/iznik/rota"');
    // Tek tetikleyici, tek panel: aria-expanded sayısı 1, controls eşleşir
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(1);
    const controls = html.match(/aria-controls="([^"]+)"/g);
    expect(controls).toHaveLength(1);
    const panelId = controls![0]!.match(/aria-controls="([^"]+)"/)![1]!;
    expect(html).toContain(`id="${panelId}"`);
  });

  it('CityNav diğer sekmeleri Link kalır (regression: davranış değişmez)', () => {
    const html = renderSection('Rota 1');
    expect(html).toContain('href="/iznik/kesfet"');
    expect(html).toContain('href="/iznik/yemek"');
    expect(html).toContain('href="/iznik/mola"');
  });

  it('panel içeriği DOM’da ama hidden — JS’siz güvenli kapalı durum', () => {
    const html = renderSection('Surlar Turu');
    // Panel sınıfı + hidden attribute aynı öğede
    expect(html).toMatch(/<div[^>]*route-overlay[^>]*hidden[^>]*>/);
    // Children (published rota listesi) SSR işaretlemesinde
    expect(html).toContain('Surlar Turu');
    // Backdrop yalnız açıkken render edilir → SSR’da yok
    expect(html).not.toContain('route-overlay-backdrop');
  });

  it('"Kendi Rotanı Oluştur" CTA’sı panel içinde, buton olarak render edilir (onCreateRoute ile)', () => {
    const html = renderSection('Rota 1');
    expect(html).toContain('Kendi rotanı oluştur');
    // CTA artık buton — href yok, onClick tetikler
    expect(html).not.toContain('href="/iznik/rota/olustur"');
    expect(html).toMatch(/<button[^>]*route-overlay__cta[^>]*>/);
  });

  it('kapat düğmesi erişilebilir ada sahip (aria-label)', () => {
    const html = renderSection('Rota 1');
    expect(html).toContain('aria-label="Rota panelini kapat"');
    expect(html).toContain('route-overlay__close');
  });

  it('POZİTİF: userRoutesSection (Rotalarım — client state) panel içinde, server children’ın ÖNÜNDE render edilir', () => {
    const html = renderToStaticMarkup(
      createElement(RoutesOverlaySection, {
        ...PROPS,
        children: 'Surlar Turu',
        userRoutesSection: createElement(
          'section',
          { 'aria-label': 'Rotalarım' },
          'Rotalarım: Göl Turu',
        ),
      }),
    );
    // Her iki bölüm de panel gövdesinde
    expect(html).toContain('Rotalarım: Göl Turu');
    expect(html).toContain('Surlar Turu');
    // Kullanıcı rotaları bölümü, published (server children) listeden ÖNCE
    expect(html.indexOf('Rotalarım: Göl Turu')).toBeLessThan(
      html.indexOf('Surlar Turu'),
    );
  });

  it('NEGATİF: userRoutesSection verilmediğinde panel children akışı DEĞİŞMEZ (regression)', () => {
    const html = renderSection('Surlar Turu');
    expect(html).toContain('Surlar Turu');
    expect(html).not.toContain('Rotalarım');
  });
});
