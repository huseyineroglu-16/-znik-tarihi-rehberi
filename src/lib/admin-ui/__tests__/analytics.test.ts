import { describe, expect, it } from 'vitest';
import { analyticsSummaryToCards } from '../analytics';
import { ANALYTICS_EVENT_NAMES } from '@/lib/api/analytics-events';

/**
 * analytics/summary sözleşme eşleme testleri (§8.4, §5.4, §16.4).
 *
 * Fixture, backend route'unun GERÇEK yanıt şekliyle birebir:
 * { range, cityScope, totals: { events, uniqueVisitors }, byEventName,
 *   sponsor: { events, byEvent } }.
 *
 *  - totals + byEventName kart üretir; PII alanları ASLA aranmaz
 *  - event etiketleri kanonik analytics-events.ts kümesinden sapmaz
 *  - sponsor eventleri "(sponsor)" etiketiyle belirtilir (§12.11)
 *  - bilinmeyen/bozuk girdi kart UYDURMAZ (fail-safe)
 */

const SUMMARY_FIXTURE = {
  range: { days: 30, since: '2026-07-18T00:00:00.000Z' },
  cityScope: 'all',
  totals: { events: 1234, uniqueVisitors: 321 },
  byEventName: [
    { event: 'page_view', count: 500 },
    { event: 'site_viewed', count: 300 },
    { event: 'audio_played', count: 200 },
    { event: 'sponsor_viewed', count: 150 },
    { event: 'sponsor_clicked', count: 84 },
  ],
  sponsor: {
    events: 234,
    byEvent: [
      { event: 'sponsor_viewed', count: 150 },
      { event: 'sponsor_clicked', count: 84 },
    ],
  },
} as const;

describe('analyticsSummaryToCards — gerçek sözleşme', () => {
  it('totals kartları üretilir (Toplam Olay, Tekil Ziyaretçi)', () => {
    const cards = analyticsSummaryToCards(SUMMARY_FIXTURE);
    const totals = cards.filter((card) => card.key.startsWith('totals.'));
    expect(totals.map((card) => [card.label, card.value])).toEqual([
      ['Toplam Olay', '1234'],
      ['Tekil Ziyaretçi', '321'],
    ]);
  });

  it('byEventName kartları Türkçe etiketle üretilir', () => {
    const cards = analyticsSummaryToCards(SUMMARY_FIXTURE);
    expect(cards.find((card) => card.key === 'event.page_view')).toMatchObject({
      label: 'Sayfa Görüntüleme',
      value: '500',
    });
    expect(cards.find((card) => card.key === 'event.site_viewed')?.label).toBe(
      'Eser Görüntüleme',
    );
    expect(cards.find((card) => card.key === 'event.audio_played')?.label).toBe('Ses Dinleme');
  });

  it('sponsor eventleri "(sponsor)" etiketiyle AYRILIR (§12.11)', () => {
    const cards = analyticsSummaryToCards(SUMMARY_FIXTURE);
    expect(cards.find((card) => card.key === 'event.sponsor_viewed')?.label).toBe(
      'Sponsor Gösterim (sponsor)',
    );
    expect(cards.find((card) => card.key === 'event.sponsor_clicked')?.label).toBe(
      'Sponsor Tıklama (sponsor)',
    );
  });

  it('bilinmeyen event adı ham adıyla gösterilir (fail-safe)', () => {
    const cards = analyticsSummaryToCards({
      totals: { events: 1, uniqueVisitors: 1 },
      byEventName: [{ event: 'future_event', count: 7 }],
    });
    expect(cards.find((card) => card.key === 'event.future_event')).toMatchObject({
      label: 'future_event',
      value: '7',
    });
  });

  it('bozuk/eksik alan kart UYDURMAZ — savunmacı okuma', () => {
    expect(analyticsSummaryToCards(null)).toEqual([]);
    expect(analyticsSummaryToCards('hata')).toEqual([]);
    expect(analyticsSummaryToCards({})).toEqual([]);
    expect(analyticsSummaryToCards({ totals: { events: 'x' } })).toEqual([]);
    expect(
      analyticsSummaryToCards({ byEventName: [{ event: 'page_view', count: NaN }] }),
    ).toEqual([]);
    expect(analyticsSummaryToCards({ byEventName: [{ count: 3 }] })).toEqual([]);
    expect(analyticsSummaryToCards({ byEventName: [{ event: 'page_view', count: '3' }] })).toEqual(
      [],
    );
  });

  it('etiket haritası kanonik event whitelist\'inin TAM kapsamını tutar (sapma yok)', () => {
    // Kanonik liste (backend-api sahipliği) ile UI etiketleri senkron:
    // fixture her kanonik event için kart üretmelidir.
    const fixture = {
      totals: { events: 10, uniqueVisitors: 2 },
      byEventName: ANALYTICS_EVENT_NAMES.map((event) => ({ event, count: 1 })),
    };
    const cards = analyticsSummaryToCards(fixture);
    const eventKeys = cards.filter((card) => card.key.startsWith('event.')).map((c) => c.key);
    expect(eventKeys).toHaveLength(ANALYTICS_EVENT_NAMES.length);
    for (const event of ANALYTICS_EVENT_NAMES) {
      expect(eventKeys, `etiket eksik: ${event}`).toContain(`event.${event}`);
    }
  });
});
