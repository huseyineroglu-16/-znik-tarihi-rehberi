import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { CityNav } from '@/components/CityNav';

/**
 * CityNav — alt tab-bar (spec §9.2).
 *
 * Regression (task): `routeTrigger` prop'u YALNIZ şehir ana sayfasındaki
 * client sarmalayıcıdan verilir; verilmezse "Rota" sekmesi `/rota` Link'i
 * olarak kalır — diğer tüm sayfalarda davranış değişmez.
 */

const BASE = {
  citySlug: 'iznik',
  lang: 'tr',
  defaultLang: 'tr',
  current: 'home',
} as const;

describe('CityNav — routeTrigger VERİLMEDİĞİNDE (tüm diğer sayfalar)', () => {
  it('tam 5 ana sekme render eder (Şehir, Keşfet, Rota, Yemek, Mola); Koleksiyon/İndir alt barda YOK', () => {
    const html = renderToStaticMarkup(createElement(CityNav, BASE));
    // 5 ana sekme
    expect(html).toContain('Şehir');
    expect(html).toContain('Keşfet');
    expect(html).toContain('Rota');
    expect(html).toContain('Yemek');
    expect(html).toContain('Mola');
    // Koleksiyon ve İndir alt barda olmamalı (sağ üste taşındı)
    expect(html).not.toContain('Koleksiyon');
    expect(html).not.toContain('İndir');
    expect(html).not.toContain('href="/iznik/koleksiyon"');
    expect(html).not.toContain('href="/iznik/indir"');
    // Toplam 5 item listelenir
    const items = html.match(/class="city-tabs__item"/g);
    expect(items).toHaveLength(5);
  });

  it('"Rota" sekmesi /rota Link’idir — buton YOK', () => {
    const html = renderToStaticMarkup(createElement(CityNav, BASE));
    expect(html).toContain('<a class="city-tabs__tab" href="/iznik/rota"');
    expect(html).not.toContain('<button');
    expect(html).not.toContain('aria-expanded');
  });

  it('aktif sekme span + aria-current="page" (Link değil)', () => {
    const html = renderToStaticMarkup(
      createElement(CityNav, { ...BASE, current: 'rota' }),
    );
    expect(html).toContain('aria-current="page"');
    expect(html).not.toContain('href="/iznik/rota"');
  });

  it('lang=en → href’ler whitelist’li ?lang=en taşır', () => {
    const html = renderToStaticMarkup(
      createElement(CityNav, { ...BASE, lang: 'en', defaultLang: 'tr' }),
    );
    expect(html).toContain('href="/iznik/rota?lang=en"');
    expect(html).toContain('href="/iznik/kesfet?lang=en"');
  });
});

describe('CityNav — routeTrigger VERİLDİĞİNDE (yalnız şehir ana sayfası)', () => {
  it('"Rota" sekmesi BUTONDUR: aria-expanded + aria-controls taşır', () => {
    const html = renderToStaticMarkup(
      createElement(CityNav, {
        ...BASE,
        routeTrigger: {
          onClick: () => {
            /* test stub — etkileşim client'ta */
          },
          expanded: false,
          controls: 'route-panel-1',
        },
      }),
    );
    expect(html).toMatch(
      /<button[^>]*class="city-tabs__tab"[^>]*aria-expanded="false"[^>]*aria-controls="route-panel-1"[^>]*>/,
    );
    expect(html).not.toContain('href="/iznik/rota"');
    // Diğer sekmeler Link kalır
    expect(html).toContain('href="/iznik/kesfet"');
    expect(html).toContain('href="/iznik/yemek"');
  });

  it('onRouteClick verildiğinde "Rota" sekmesi butondur', () => {
    const html = renderToStaticMarkup(
      createElement(CityNav, {
        ...BASE,
        onRouteClick: () => {},
      }),
    );
    expect(html).toContain('<button type="button" class="city-tabs__tab"');
    expect(html).not.toContain('href="/iznik/rota"');
  });

  it('aktif sekme (current) Link/buton değil span kalır', () => {
    const html = renderToStaticMarkup(
      createElement(CityNav, {
        ...BASE,
        current: 'kesfet',
        routeTrigger: {
          onClick: () => {
            /* test stub */
          },
          expanded: true,
          controls: 'route-panel-1',
        },
      }),
    );
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('aria-expanded="true"');
  });
});
