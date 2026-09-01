import { describe, expect, it } from 'vitest';
import { buildStopsPayload, translationsPayload } from '../RoutesManager';
import type { TranslationsValue } from '../TranslationsInput';

/**
 * RoutesManager payload normalizasyonu (kanonik sunucu sözleşmesiyle
 * hizalama — isValidTranslations BOŞ DİZEYİ reddeder; i18n-content-security).
 *
 * SitesManager translationsPayload deseni ile AYNI semantik: trim kontrolü,
 * boş değer payload'a girmez, tümü boşsa undefined.
 */

describe('translationsPayload — boş dil değeri payload\'a girmez', () => {
  it('yalnızca tr doluysa en anahtarı HİÇ gönderilmez', () => {
    const value: TranslationsValue = { tr: 'Surlar Turu', en: '' };
    expect(translationsPayload(value)).toEqual({ tr: 'Surlar Turu' });
    expect(translationsPayload(value)).not.toHaveProperty('en');
  });

  it('yalnızca en doluysa tr anahtarı HİÇ gönderilmez', () => {
    const value: TranslationsValue = { tr: '', en: 'Walls Tour' };
    expect(translationsPayload(value)).toEqual({ en: 'Walls Tour' });
    expect(translationsPayload(value)).not.toHaveProperty('tr');
  });

  it('her iki dil doluysa ikisi de korunur', () => {
    expect(translationsPayload({ tr: 'Surlar Turu', en: 'Walls Tour' })).toEqual({
      tr: 'Surlar Turu',
      en: 'Walls Tour',
    });
  });

  it('tümü boş (veya yalnızca boşluk) ise undefined döner', () => {
    expect(translationsPayload({ tr: '', en: '' })).toBeUndefined();
    expect(translationsPayload({ tr: '   ', en: ' \t ' })).toBeUndefined();
  });
});

describe('buildStopsPayload — durak notu normalizasyonu (route-stops.ts sözleşmesi)', () => {
  it('tek dilli not yalnızca dolu dili içerir (boş en gönderilmez)', () => {
    const [stop] = buildStopsPayload([
      { kind: 'site', refId: 'site-1', visitTimeMin: '30', note: { tr: 'Giriş ücretli', en: '' } },
    ]);
    expect(stop).toEqual({ order: 0, siteId: 'site-1', visitTimeMin: 30, note: { tr: 'Giriş ücretli' } });
    expect((stop?.note as Record<string, unknown>)).not.toHaveProperty('en');
  });

  it('yalnızca en dolu not da kabul edilir', () => {
    const [stop] = buildStopsPayload([
      { kind: 'place', refId: 'place-1', visitTimeMin: '', note: { tr: '', en: 'Paid entry' } },
    ]);
    expect(stop).toEqual({ order: 0, placeId: 'place-1', note: { en: 'Paid entry' } });
  });

  it('tümü boş not tamamen atlanır (note alanı yok)', () => {
    const [stop] = buildStopsPayload([
      { kind: 'site', refId: 'site-1', visitTimeMin: '15', note: { tr: '', en: '' } },
    ]);
    expect(stop).toEqual({ order: 0, siteId: 'site-1', visitTimeMin: 15 });
    expect(stop).not.toHaveProperty('note');
  });

  it('photo durağı photoPointId ile ve sıralı order ile gönderilir', () => {
    const stops = buildStopsPayload([
      { kind: 'site', refId: 's1', visitTimeMin: '', note: { tr: '', en: '' } },
      { kind: 'photo', refId: 'p1', visitTimeMin: '5', note: { tr: 'Manzara', en: '  ' } },
    ]);
    expect(stops).toEqual([
      { order: 0, siteId: 's1' },
      { order: 1, photoPointId: 'p1', visitTimeMin: 5, note: { tr: 'Manzara' } },
    ]);
  });
});
