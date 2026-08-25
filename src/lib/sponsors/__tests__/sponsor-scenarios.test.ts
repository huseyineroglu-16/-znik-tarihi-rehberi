import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * §21.7 Sponsor — SENARYO AKIŞ testleri (görev tanımındaki kesin senaryo).
 *
 * ranking.test.ts kural bazını (boost, limit, yerleştirme) kapsıyor; bu
 * dosya görevdeki spesifik senaryoyu ve soft-delete görünürlüğünü bağlar:
 *  - limit=10, 5 aktif sponsor + 10 organik → EN FAZLA 3 sponsor, ilk 3
 *    içinde, EN YAKIN organik korunur.
 *  - Sponsorlu mekan soft-delete edilir → nearby sorgusu (kanonik
 *    publishedPlacesWhere) onu listeye ALMAZ.
 */

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findFirst: vi.fn() },
    place: { findMany: vi.fn() },
    site: { findMany: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import {
  getNearbyRecommendations,
  parseRecommendationQuery,
  rankRecommendations,
  type RankingPlace,
  type RankingSponsorship,
} from '@/lib/sponsors/ranking';

const cityFindFirst = vi.mocked(prisma.city.findFirst);
const placeFindMany = vi.mocked(prisma.place.findMany);

const NOW = new Date('2026-08-19T12:00:00.000Z');

function sponsorship(overrides: Partial<RankingSponsorship> = {}): RankingSponsorship {
  return {
    id: 'sp-1',
    label: { tr: 'Sponsorlu', en: 'Sponsored' },
    active: true,
    startDate: new Date('2026-01-01T00:00:00.000Z'),
    endDate: new Date('2026-12-31T23:59:59.000Z'),
    priority: 0,
    radiusMeters: 800,
    ...overrides,
  };
}

function place(overrides: Partial<RankingPlace> = {}): RankingPlace {
  return {
    id: 'place-1',
    slug: 'place-1',
    name: { tr: 'Mekan 1', en: 'Place 1' },
    category: 'restaurant',
    lat: 40.44,
    lng: 29.72,
    openingHours: null,
    familyFriendly: false,
    outdoor: false,
    indoor: false,
    toilet: false,
    parking: false,
    sponsorships: [],
    ...overrides,
  };
}

function query(overrides: Record<string, string> = {}): URLSearchParams {
  return new URLSearchParams({
    citySlug: 'iznik',
    lat: '40.44',
    lng: '29.72',
    type: 'food',
    ...overrides,
  });
}

describe('§21.7 senaryo: limit=10, 5 aktif sponsor + 10 organik', () => {
  it('en fazla 3 sponsor, hepsi ilk 3 slotta, en yakın organik listede', () => {
    // 5 aktif sponsorlu mekan (hepsi boost almaya HAKLI).
    const sponsored = Array.from({ length: 5 }, (_, i) =>
      place({
        id: `sp-${i}`,
        slug: `sp-${i}`,
        lat: 40.4402,
        lng: 29.7202,
        sponsorships: [sponsorship({ id: `s-${i}` })],
      }),
    );
    // 10 organik mekan; ilki SPONSORLARDAN DAHİ YAKIN.
    const organics = Array.from({ length: 10 }, (_, i) =>
      place({
        id: `org-${i}`,
        slug: `org-${i}`,
        category: 'local_food',
        lat: i === 0 ? 40.44001 : 40.4405 + i * 0.0001,
        lng: i === 0 ? 29.72001 : 29.7205 + i * 0.0001,
      }),
    );

    const items = rankRecommendations(
      [...sponsored, ...organics],
      parseRecommendationQuery(query()), // limit=10 (varsayılan)
      NOW,
    );

    // Sayı sözleşmesi: tam 10 sonuç, EN FAZLA 3 sponsorlu (§12.8).
    expect(items).toHaveLength(10);
    const sponsoredItems = items.filter((i) => i.sponsored);
    expect(sponsoredItems.length).toBeLessThanOrEqual(3);
    expect(sponsoredItems.length).toBe(3); // 5 aday → tavana oturur

    // Yerleştirme: sponsorlu sonuçlar İLK 3 içinde (§12.9).
    expect(items.slice(0, 3).every((i) => i.sponsored)).toBe(true);
    expect(items.slice(3).some((i) => i.sponsored)).toBe(false);

    // En yakın organik (org-0) gizlenmez — listede KALIR (§12.9).
    expect(items.some((i) => i.placeId === 'org-0')).toBe(true);

    // Sponsorlu etiket yalnız sponsorlu sonuçlarda.
    for (const item of items) {
      if (item.sponsored) expect(item.label).toBe('Sponsorlu');
      else expect(item.label).toBeUndefined();
    }
  });

  it('showSponsored=false: 5 sponsorlu + 5 organik → HİÇBİR sonuç sponsorlu değil', () => {
    const sponsored = Array.from({ length: 5 }, (_, i) =>
      place({
        id: `sp-${i}`,
        slug: `sp-${i}`,
        sponsorships: [sponsorship({ id: `s-${i}` })],
      }),
    );
    const organics = Array.from({ length: 5 }, (_, i) =>
      place({ id: `org-${i}`, slug: `org-${i}`, category: 'local_food' }),
    );

    const items = rankRecommendations(
      [...sponsored, ...organics],
      parseRecommendationQuery(query({ showSponsored: 'false' })),
      NOW,
    );

    expect(items).toHaveLength(10);
    expect(items.some((i) => i.sponsored)).toBe(false);
    expect(items.every((i) => i.label === undefined)).toBe(true);
  });
});

describe('§21.7 senaryo: sponsorlu mekan soft-delete → nearby GÖRÜNMEZ', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cityFindFirst.mockResolvedValue({
      id: 'city-1',
      slug: 'iznik',
      name: { tr: 'İznik' },
      country: 'TR',
      centerLat: 40.44,
      centerLng: 29.72,
      defaultZoom: 15,
      boundingBox: { west: 29.6, south: 40.35, east: 29.8, north: 40.5 },
      supportedLangs: ['tr', 'en'],
      defaultLang: 'tr',
      coverImage: null,
      themeColor: null,
      publishedAt: new Date(),
    } as never);
    placeFindMany.mockResolvedValue([] as never);
  });
  afterEach(() => vi.restoreAllMocks());

  it('kanonik publishedPlacesWhere soft-delete (deletedAt: null) filtresi uygular', async () => {
    const result = await getNearbyRecommendations(
      parseRecommendationQuery(query()),
      NOW,
    );
    expect(result.ok).toBe(true);

    // Soft-delete edilmiş sponsorlu mekan sorgu katmanında ELENİR —
    // deletedAt: null olmayan kayıt nearby sonucuna GİREMEZ (§7.8).
    const where = placeFindMany.mock.calls[0]![0]!.where as Record<string, unknown>;
    expect(where.deletedAt).toBeNull();
    expect(where.published).toBe(true);
    expect(where.cityId).toBe('city-1');
  });
});
