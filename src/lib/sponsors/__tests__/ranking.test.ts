import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findFirst: vi.fn() },
    place: { findMany: vi.fn() },
    site: { findMany: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import {
  ALLOWED_CATEGORIES_BY_TYPE,
  computeSponsorBoost,
  findBoostEligibleSponsorship,
  getNearbyRecommendations,
  isOpenNow,
  maxSponsoredForLimit,
  parseRecommendationQuery,
  rankRecommendations,
  type RankingPlace,
  type RankingSponsorship,
} from '@/lib/sponsors/ranking';

const cityFindFirst = vi.mocked(prisma.city.findFirst);
const placeFindMany = vi.mocked(prisma.place.findMany);
const siteFindMany = vi.mocked(prisma.site.findMany);

// ─────────────────────────── Fixtures ───────────────────────────

const NOW = new Date('2026-08-19T12:00:00.000Z'); // Çarşamba (isOpenNow testleri)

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

// ─────────────────────────── §12.3 Girdi doğrulama ───────────────────────────

describe('parseRecommendationQuery (spec §12.3)', () => {
  it('varsayılanlar: radius=800, limit=10, openNowOnly=false, showSponsored=true', () => {
    const parsed = parseRecommendationQuery(query());
    expect(parsed.radiusMeters).toBe(800);
    expect(parsed.limit).toBe(10);
    expect(parsed.openNowOnly).toBe(false);
    expect(parsed.showSponsored).toBe(true);
    expect(parsed.lang).toBe('tr');
    expect(parsed.type).toBe('food');
  });

  it('geçersiz type → 400 (enum whitelist)', () => {
    expect(() => parseRecommendationQuery(query({ type: 'hotel' }))).toThrowError(/parametre/);
  });

  it('radiusMeters üst sınırı 5000 → aşım reddi', () => {
    expect(() => parseRecommendationQuery(query({ radiusMeters: '5001' }))).toThrowError();
    expect(parseRecommendationQuery(query({ radiusMeters: '5000' })).radiusMeters).toBe(5000);
  });

  it('limit üst sınırı 50 → aşım reddi', () => {
    expect(() => parseRecommendationQuery(query({ limit: '51' }))).toThrowError();
    expect(parseRecommendationQuery(query({ limit: '50' })).limit).toBe(50);
  });

  it('geçersiz lat/lng → reddi', () => {
    expect(() => parseRecommendationQuery(query({ lat: '91' }))).toThrowError();
    expect(() => parseRecommendationQuery(query({ lng: 'abc' }))).toThrowError();
  });

  it('geçersiz lang → reddi (kanonik whitelist)', () => {
    expect(() => parseRecommendationQuery(query({ lang: 'de' }))).toThrowError();
  });

  it('§12.1: istemciden boost/sponsor parametresi KABUL EDİLMEZ', () => {
    for (const forbidden of ['boost', 'sponsorBoost', 'priority', 'sponsor']) {
      try {
        parseRecommendationQuery(query({ [forbidden]: '999' }));
        expect.unreachable(`${forbidden} reddedilmeliydi`);
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
      }
    }
  });

  it('openNowOnly/showSponsored katı bool', () => {
    expect(() => parseRecommendationQuery(query({ openNowOnly: 'yes' }))).toThrowError();
    expect(parseRecommendationQuery(query({ showSponsored: 'false' })).showSponsored).toBe(false);
  });
});

// ─────────────────────────── §12.5 Mesafe ───────────────────────────

describe('mesafe (spec §12.5)', () => {
  it('haversine: ~0.01° boylam ekvatorda ≈ 1112 m; negatif olamaz', () => {
    const items = rankRecommendations(
      [place({ lat: 0, lng: 0.01 })],
      parseRecommendationQuery(query({ lat: '0', lng: '0', radiusMeters: '5000' })),
      NOW,
    );
    expect(items).toHaveLength(1);
    expect(items[0]!.distanceMeters).toBeGreaterThan(1100);
    expect(items[0]!.distanceMeters).toBeLessThan(1130);
  });

  it('radius dışı mekan listeye GİRMEZ (§12.4)', () => {
    const items = rankRecommendations(
      [place({ lat: 40.5, lng: 29.8 })], // ~10+ km uzak
      parseRecommendationQuery(query()),
      NOW,
    );
    expect(items).toHaveLength(0);
  });
});

// ─────────────────────────── §12.7 Sponsor boost ───────────────────────────

describe('sponsor boost kuralları (spec §12.7, §21.7)', () => {
  it('aktif + tarih içinde + radius içinde → boost uygulanır', () => {
    const found = findBoostEligibleSponsorship(place({ sponsorships: [sponsorship()] }), 100, NOW, 'tr');
    expect(found).not.toBeNull();
    expect(found!.boost).toBe(15);
    expect(found!.label).toBe('Sponsorlu');
  });

  it('boost = 15 + priority*1, max 30 (§12.7)', () => {
    expect(computeSponsorBoost(0)).toBe(15);
    expect(computeSponsorBoost(10)).toBe(25);
    expect(computeSponsorBoost(100)).toBe(30); // üst sınır
  });

  it('§21.7: expired sponsorluk boost ALMAZ', () => {
    const expired = sponsorship({ endDate: new Date('2026-08-16T23:59:59.000Z') });
    expect(findBoostEligibleSponsorship(place({ sponsorships: [expired] }), 100, NOW, 'tr')).toBeNull();
  });

  it('§21.7: henüz başlamamış sponsorluk boost ALMAZ', () => {
    const future = sponsorship({ startDate: new Date('2026-08-20T00:00:00.000Z') });
    expect(findBoostEligibleSponsorship(place({ sponsorships: [future] }), 100, NOW, 'tr')).toBeNull();
  });

  it('§21.7: sponsorship radius dışı → boost ALMAZ', () => {
    const s = sponsorship({ radiusMeters: 200 });
    expect(findBoostEligibleSponsorship(place({ sponsorships: [s] }), 300, NOW, 'tr')).toBeNull();
  });

  it('active=false sponsorluk boost ALMAZ (§12.4)', () => {
    const inactive = sponsorship({ active: false });
    expect(findBoostEligibleSponsorship(place({ sponsorships: [inactive] }), 100, NOW, 'tr')).toBeNull();
  });

  it('etiketi çözümlenemeyen sponsorluk gösterilmez (§12.9 etiket zorunlu)', () => {
    const unlabeled = sponsorship({ label: { tr: '', en: '' } });
    expect(findBoostEligibleSponsorship(place({ sponsorships: [unlabeled] }), 100, NOW, 'tr')).toBeNull();
  });
});

// ─────────────────────────── §12.8 + §12.9 Limitler ve yerleştirme ───────────────────────────

describe('sponsor limitleri ve yerleştirme (spec §12.8, §12.9, §21.7)', () => {
  it('maxSponsoredForLimit: 10→3, 4→1, 1→0, 50→3', () => {
    expect(maxSponsoredForLimit(10)).toBe(3);
    expect(maxSponsoredForLimit(4)).toBe(1);
    expect(maxSponsoredForLimit(1)).toBe(0);
    expect(maxSponsoredForLimit(50)).toBe(3);
  });

  it('§21.7: limit=10 iken 6 sponsorlu adaydan en fazla 3′ü sponsorlu döner', () => {
    const places = Array.from({ length: 6 }, (_, i) =>
      place({
        id: `sp-place-${i}`,
        slug: `sp-place-${i}`,
        sponsorships: [sponsorship({ id: `sp-${i}` })],
      }),
    );
    // Organik adaylar da olsun
    places.push(
      ...Array.from({ length: 8 }, (_, i) =>
        place({ id: `org-${i}`, slug: `org-${i}`, category: 'local_food' }),
      ),
    );
    const items = rankRecommendations(places, parseRecommendationQuery(query()), NOW);
    expect(items).toHaveLength(10);
    expect(items.filter((i) => i.sponsored)).toHaveLength(3);
    // Yerleştirme: sponsorlu sonuçlar ilk 3 içinde (§12.9)
    expect(items.slice(0, 3).every((i) => i.sponsored)).toBe(true);
    expect(items.slice(3).some((i) => i.sponsored)).toBe(false);
  });

  it('§21.7: showSponsored=false → sponsor GÖRÜNMEZ (boost ve etiket yok)', () => {
    const items = rankRecommendations(
      [place({ sponsorships: [sponsorship()] })],
      parseRecommendationQuery(query({ showSponsored: 'false' })),
      NOW,
    );
    expect(items).toHaveLength(1);
    expect(items[0]!.sponsored).toBe(false);
    expect(items[0]!.label).toBeUndefined();
  });

  it('§12.9: en yakın organik sonuç gizlenmez', () => {
    // 3 sponsorlu + çok sayıda uzak organik + 1 ÇOK yakın organik.
    // Yakın organik, skor olarak öne geçemese bile listede KALMAK zorunda.
    const sponsoredPlaces = Array.from({ length: 3 }, (_, i) =>
      place({
        id: `sp-${i}`,
        slug: `sp-${i}`,
        lat: 40.4401,
        lng: 29.7201,
        toilet: true,
        sponsorships: [sponsorship({ id: `s${i}`, priority: 10 })],
      }),
    );
    const farOrganics = Array.from({ length: 9 }, (_, i) =>
      place({ id: `far-${i}`, slug: `far-${i}`, lat: 40.443, lng: 29.723, toilet: true }),
    );
    const nearestOrganic = place({ id: 'nearest', slug: 'nearest', lat: 40.44001, lng: 29.72001 });
    const items = rankRecommendations(
      [...sponsoredPlaces, ...farOrganics, nearestOrganic],
      parseRecommendationQuery(query()),
      NOW,
    );
    expect(items).toHaveLength(10);
    expect(items.some((i) => i.placeId === 'nearest')).toBe(true);
  });

  it('sponsor etiketi lang parametre ile çoklu dilde çözümlenir (§12.9)', () => {
    const items = rankRecommendations(
      [place({ sponsorships: [sponsorship()] })],
      parseRecommendationQuery(query({ lang: 'en' })),
      NOW,
    );
    expect(items[0]!.sponsored).toBe(true);
    expect(items[0]!.label).toBe('Sponsored');
  });

  it("sponsorlu mekan organik havuzda boost'suz yarışır (seçilemezse organik döner)", () => {
    // 4 sponsorlu aday, limit=4 → yalnız 1 sponsorlu slot; kalan 3 slot organik.
    const places = Array.from({ length: 4 }, (_, i) =>
      place({
        id: `p-${i}`,
        slug: `p-${i}`,
        sponsorships: [sponsorship({ id: `s-${i}` })],
      }),
    );
    const items = rankRecommendations(places, parseRecommendationQuery(query({ limit: '4' })), NOW);
    expect(items).toHaveLength(4);
    expect(items.filter((i) => i.sponsored)).toHaveLength(1);
    // Sponsorlu seçilmeyenler etiketsiz (organik) döner
    expect(items.filter((i) => !i.sponsored).every((i) => i.label === undefined)).toBe(true);
  });

  it('openNowOnly=true → kapalı mekanlar elenir (§12.3)', () => {
    const open = place({ id: 'open', slug: 'open', openingHours: { alwaysOpen: true } });
    const closed = place({ id: 'closed', slug: 'closed' });
    const items = rankRecommendations(
      [open, closed],
      parseRecommendationQuery(query({ openNowOnly: 'true' })),
      NOW,
    );
    expect(items).toHaveLength(1);
    expect(items[0]!.placeId).toBe('open');
    expect(items[0]!.openNow).toBe(true);
  });

  it('tür dışı kategori elenir: break sorgusunda restaurant dönmez (§12.4)', () => {
    const items = rankRecommendations(
      [place({ category: 'restaurant' })],
      parseRecommendationQuery(query({ type: 'break' })),
      NOW,
    );
    expect(items).toHaveLength(0);
    expect(ALLOWED_CATEGORIES_BY_TYPE.break).not.toContain('restaurant');
  });

  it('deterministik: yakın organik mekan uzak olandan önce (§12.1 yakınlık)', () => {
    const near = place({ id: 'near', slug: 'a-near', lat: 40.4401, lng: 29.7201 });
    const far = place({ id: 'far', slug: 'b-far', lat: 40.445, lng: 29.725 });
    const items = rankRecommendations([far, near], parseRecommendationQuery(query()), NOW);
    expect(items[0]!.placeId).toBe('near');
  });
});

// ─────────────────────────── openNow yorumu ───────────────────────────

describe('isOpenNow (belgelenmiş openingHours biçimleri)', () => {
  it('alwaysOpen → her zaman açık', () => {
    expect(isOpenNow({ alwaysOpen: true }, NOW)).toBe(true);
  });

  it('gün aralığı: açık saatte true, kapalı saatte false', () => {
    // NOW = 12:00Z → İstanbul 15:00 (çarşamba)
    const hours = { wed: '09:00-23:00' };
    expect(isOpenNow(hours, NOW)).toBe(true);
    expect(isOpenNow({ wed: '16:00-23:00' }, NOW)).toBe(false); // 15:00 < 16:00
  });

  it('uzun gün adı ve çoklu aralık desteklenir', () => {
    expect(isOpenNow({ wednesday: ['09:00-13:00', '14:00-23:00'] }, NOW)).toBe(true);
  });

  it('gece yarısını geçen aralık desteklenir', () => {
    expect(isOpenNow({ wed: '18:00-02:00' }, NOW)).toBe(false); // 15:00
    expect(isOpenNow({ wed: '14:00-02:00' }, NOW)).toBe(true); // 15:00
  });

  it('başka gün / bozuk veri → false (fail-safe)', () => {
    expect(isOpenNow({ mon: '09:00-23:00' }, NOW)).toBe(false);
    expect(isOpenNow(null, NOW)).toBe(false);
    expect(isOpenNow('09:00-23:00', NOW)).toBe(false);
    expect(isOpenNow({ wed: 'garbage' }, NOW)).toBe(false);
  });
});

// ─────────────────────────── DB sorgusu ───────────────────────────

describe('getNearbyRecommendations (spec §8.3, §21.7)', () => {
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
    siteFindMany.mockResolvedValue([] as never);
  });

  it('unpublished/unknown şehir → 404', async () => {
    cityFindFirst.mockResolvedValue(null as never);
    const result = await getNearbyRecommendations(parseRecommendationQuery(query()));
    expect(result).toEqual({ ok: false, status: 404 });
  });

  it('§21.7: sponsorluk tarihi içerik sıralamasını etkilemez — Site tablosu SORGULANMAZ', async () => {
    placeFindMany.mockResolvedValue([
      place({ sponsorships: [sponsorship()] }),
    ] as never);
    const result = await getNearbyRecommendations(parseRecommendationQuery(query()), NOW);
    expect(result.ok).toBe(true);
    expect(siteFindMany).not.toHaveBeenCalled();
    // Yalnız Place sorgulandı; where kanonik published filtresiyle geldi
    const where = placeFindMany.mock.calls[0]![0]!.where as Record<string, unknown>;
    expect(where.published).toBe(true);
    expect(where.cityId).toBe('city-1');
  });
});

// Çevre temizliği: vitest env stub'ları yok (bu dosyada kullanılmıyor)
afterEach(() => {
  vi.restoreAllMocks();
});
