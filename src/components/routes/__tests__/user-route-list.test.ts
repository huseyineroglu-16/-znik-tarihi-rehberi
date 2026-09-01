import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  buildUserRouteSession,
  UserRouteList,
  type SavedUserRoute,
} from '@/components/routes/UserRouteList';
import type { LanguageCode, TransportMode } from '@/lib/providers/types';
import type { NavigatorStop } from '@/components/route-navigator/navigator-core';

/**
 * UserRouteList — "Rotalarım" (geçici kullanıcı rotaları) bölümü
 * (map-3d-pwa; spec §9.2, §16.2).
 *
 * Kabul kriterleri:
 *  - Kayıtlı rotalar (bellek-içi host state'i) "Rotalarım" başlığı altında
 *    listelenir: ad (YALNIZ metin — React escape), durak sayısı, ulaşım
 *    rozeti, "Başlat" ve "Sil" eylemleri.
 *  - Boş liste → bölüm render EDİLMEZ (kayıt yokken yüzey yok).
 *  - buildUserRouteSession: PredefinedRouteList deseni — konum VAR → start;
 *    reddi/timeout → start YOK + locationFallback (ilk duraktan başlar).
 *  - §16.2: kaynak taraması — storage/URL/log YASAK; ad HTML olarak
 *    render EDİLMEZ (XSS negatifi: ham <img> YOK, kaçışlı metin VAR).
 */

const CENTER = { lat: 40.4403, lng: 29.7203 };

const STOPS: readonly NavigatorStop[] = [
  { id: 's1', name: 'Ayasofya', lat: 40.44, lng: 29.72 },
  { id: 's2', name: 'Yeşil Cami', lat: 40.441, lng: 29.72 },
];

function makeRoute(
  overrides: Partial<SavedUserRoute> = {},
): SavedUserRoute {
  return {
    id: 'user-route-1',
    name: 'Surlar Turu',
    stops: STOPS,
    transportMode: 'walking' as TransportMode,
    ...overrides,
  };
}

function renderList(
  routes: readonly SavedUserRoute[],
  lang: LanguageCode = 'tr',
): string {
  return renderToStaticMarkup(
    createElement(UserRouteList, {
      routes,
      citySlug: 'iznik',
      lang,
      approximate: false,
      center: CENTER,
      zoom: 15,
      onRemove: () => undefined,
    }),
  );
}

describe('UserRouteList — SSR işaretlemesi', () => {
  it('NEGATİF: boş bellek-içi liste → bölüm render EDİLMEZ (kayıt yokken yüzey yok)', () => {
    expect(renderList([])).toBe('');
  });

  it('POZİTİF: kayıtlı rotalar "Rotalarım" altında listelenir — ad, durak sayısı, ulaşım rozeti, Başlat/Sil', () => {
    const html = renderList([
      makeRoute(),
      makeRoute({ id: 'user-route-2', name: 'Göl Turu', transportMode: 'bike' }),
    ]);
    expect(html).toContain('Rotalarım');
    expect(html).toContain('Surlar Turu');
    expect(html).toContain('Göl Turu');
    expect(html).toContain('2 durak');
    expect(html).toContain('Yürüyüş');
    expect(html).toContain('Bisiklet');
    expect(html).toContain('Başlat');
    expect(html).toContain('Sil');
    // Oturum ipucu (bellek-içi — yenilemede silinir)
    expect(html).toContain('yalnız bu sayfa oturumunda saklanır');
  });

  it('POZİTİF: (en) İngilizce etiketler', () => {
    const html = renderList([makeRoute({ transportMode: 'car' })], 'en');
    expect(html).toContain('My routes');
    expect(html).toContain('2 stops');
    expect(html).toContain('Car');
    expect(html).toContain('Start');
    expect(html).toContain('Delete');
    expect(html).toContain('cleared on refresh');
  });

  it('NEGATİF (XSS): rota adı YALNIZ metin olarak render edilir — ham HTML YOK, kaçışlı metin VAR', () => {
    const evil = '<img src=x onerror=alert(1)><script>alert(2)</script>';
    const html = renderList([makeRoute({ name: evil })]);
    // Ham etiket açılmaz (React escape — dangerouslySetInnerHTML YOK)
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    // Kaçışlı metin olarak görünüyor
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&lt;script&gt;alert(2)&lt;/script&gt;');
  });
});

describe('buildUserRouteSession — PredefinedRouteList başlatma deseni', () => {
  it('POZİTİF: konum VAR → start = konum, locationFallback false', () => {
    const session = buildUserRouteSession(makeRoute(), {
      kind: 'located',
      start: { lat: 40.4395, lng: 29.7201 },
    });
    expect(session).toEqual({
      stops: STOPS,
      transportMode: 'walking',
      start: { lat: 40.4395, lng: 29.7201 },
      locationFallback: false,
    });
  });

  it('NEGATİF: GPS reddi/timeout → start YOK + locationFallback true (rota ilk duraktan başlar, BLOKLANMAZ)', () => {
    const session = buildUserRouteSession(makeRoute(), { kind: 'fallback' });
    expect(session).toEqual({
      stops: STOPS,
      transportMode: 'walking',
      locationFallback: true,
    });
    expect('start' in session).toBe(false);
  });

  it('POZİTİF: durak sırası korunur — kayıt anındaki sites dizi sırası (sıralama UI’ı kapsam dışı)', () => {
    const session = buildUserRouteSession(makeRoute(), { kind: 'fallback' });
    expect(session.stops.map((s) => s.id)).toEqual(['s1', 's2']);
  });
});

describe('kaynak taraması — §16.2 storage/URL yasağı + HTML enjeksiyon yüzeyi', () => {
  // Yorumlar ayıklanır — yalnızca GERÇEK kod kullanımı ihlal sayılır.
  const SOURCE = readFileSync(
    resolve(process.cwd(), 'src/components/routes/UserRouteList.tsx'),
    'utf8',
  )
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"])\/\/[^\n]*/g, '$1');

  it('NEGATİF: rota verisi localStorage/sessionStorage/cookie/URL/log yüzeylerine YAZILMAZ', () => {
    expect(SOURCE).not.toContain('localStorage');
    expect(SOURCE).not.toContain('sessionStorage');
    expect(SOURCE).not.toContain('document.cookie');
    expect(SOURCE).not.toContain('history.pushState');
    expect(SOURCE).not.toContain('history.replaceState');
    expect(SOURCE).not.toContain('URLSearchParams');
    expect(SOURCE).not.toContain('analytics');
  });

  it('NEGATİF: dangerouslySetInnerHTML YOK (ad yalnız React-escaped metin)', () => {
    expect(SOURCE).not.toContain('dangerouslySetInnerHTML');
  });
});
