import { ApiError } from '@/lib/api-security/safeError';
import {
  validateCitySlug,
  validateEnumValue,
  validateLangParam,
  validateLatitude,
  validateLongitude,
  validateRadiusMeters,
} from '@/lib/api-security/validate';
import { findPublishedCityBySlug } from '@/lib/api/public-queries';
import { publishedPlacesWhere } from '@/lib/db/published';
import { prisma } from '@/lib/db/prisma';
import { DEFAULT_LANGUAGE } from '@/lib/i18n/languages';
import { resolveTranslation } from '@/lib/i18n/translations';
import type { LanguageCode } from '@/lib/providers/types';
import { haversineMeters } from '@/lib/routing/optimize';

/**
 * TEK kanonik sponsorlu mekan ranking implementasyonu (spec §12 — tümü).
 *
 * Sahiplik: backend-api (sponsor-ranking politikası; AGENTS.md §4).
 *
 * Yeniden kullanılan kanonik primitifler (kopya YOK):
 *  - Haversine: src/lib/routing/optimize.ts (map-3d-pwa çekirdeği)
 *  - Published filtre: src/lib/db/published.ts (publishedPlacesWhere)
 *  - Girdi doğrulama: src/lib/api-security/validate.ts
 *  - Translation çözümleme: src/lib/i18n/translations.ts
 *
 * Güvenlik ilkeleri (§12.1):
 *  - Sponsor boost YALNIZCA server-side hesaplanır; istemciden gelen
 *    boost/sponsor parametreleri kabul EDİLMEZ (bilinmeyen query parametresi
 *    reddi ile zorlanır).
 *  - Sponsorlu sonuç ZORUNLU görünür etiketle döner; etiketi çözümlenemeyen
 *    sponsorluk fail-safe olarak boost ALMAZ (§12.9 "etiket görünür olur").
 *  - Sponsor içerik tarihi içerik (Site) sıralamasını etkilemez; bu modül
 *    YALNIZCA Place + Sponsorship tablolarına dokunur (§12.1, §21.7).
 */

// ─────────────────────────── §12.2 Türler ───────────────────────────

export const RECOMMENDATION_TYPES = ['food', 'break'] as const;
export type RecommendationType = (typeof RECOMMENDATION_TYPES)[number];

/** §12.2: food kapsamı. */
export const FOOD_CATEGORIES = [
  'restaurant',
  'local_food',
  'breakfast',
  'fast_food',
] as const;

/** §12.2: break kapsamı. */
export const BREAK_CATEGORIES = [
  'cafe',
  'coffee_shop',
  'tea_garden',
  'dessert_shop',
  'rest_point',
] as const;

export const ALLOWED_CATEGORIES_BY_TYPE: Readonly<
  Record<RecommendationType, readonly string[]>
> = {
  food: FOOD_CATEGORIES,
  break: BREAK_CATEGORIES,
};

/** Admin place CRUD'unun kabul ettiği kategori whitelist'i (§12.2 birleşimi). */
export const PLACE_CATEGORIES: readonly string[] = [
  ...FOOD_CATEGORIES,
  ...BREAK_CATEGORIES,
];

/** Türün "birincil" kategorisi — categoryMatchBonus bu eşleşmede uygulanır. */
const PRIMARY_CATEGORY_BY_TYPE: Readonly<Record<RecommendationType, string>> = {
  food: 'restaurant',
  break: 'cafe',
};

// ─────────────────────────── §12.3 Girdi sınırları ───────────────────────────

export const DEFAULT_RADIUS_METERS = 800;
export const MAX_RADIUS_METERS = 5_000;
export const DEFAULT_LIMIT = 10;
export const MAX_LIMIT = 50;

// ─────────────────────────── §12.6 Skor katsayıları ───────────────────────────

export const RANKING_WEIGHTS = {
  baseScore: 100,
  distanceWeight: 60,
  openNowBonus: 15,
  adminPriorityWeight: 2,
  sponsorBoost: 20,
  categoryMatchBonus: 10,
  featureBonus: 5,
} as const;

// ─────────────────────────── §12.7 Sponsor boost ───────────────────────────

export const SPONSOR_BOOST_PARAMS = {
  baseSponsorBoost: 15,
  sponsorPriorityWeight: 1,
  maxSponsorBoost: 30,
} as const;

// ─────────────────────────── §12.8 Sponsor limitleri ───────────────────────────

export const SPONSOR_LIMITS = {
  maxSponsoredResults: 3,
  maxSponsoredRatio: 0.3,
} as const;

/**
 * Sponsorship.priority admin bound'u (§7.9 şema kararı: 0..10 CHECK).
 * Admin CRUD endpoint'leri (Faz 8A) bu TEK kaynaktan doğrular.
 */
export const SPONSORSHIP_PRIORITY_MAX = 10;

// ─────────────────────────── Girdi doğrulama (§12.3) ───────────────────────────

/** Kabul edilen query parametreleri — DIŞINDAKİ HER ŞEY REDDEDİLİR.
 * (§12.1: istemciden boost/sponsor parametresi kabul edilmez.) */
const ALLOWED_QUERY_PARAMS: ReadonlySet<string> = new Set([
  'citySlug',
  'lat',
  'lng',
  'type',
  'radiusMeters',
  'limit',
  'lang',
  'openNowOnly',
  'showSponsored',
]);

export interface RecommendationQuery {
  citySlug: string;
  userLocation: { lat: number; lng: number };
  type: RecommendationType;
  radiusMeters: number;
  limit: number;
  lang: LanguageCode;
  openNowOnly: boolean;
  showSponsored: boolean;
}

function fieldError(field: string, reason: string): ApiError {
  return new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
    details: { fields: [{ field, reason }] },
  });
}

/** Katı bool parse: yalnızca "true"/"false". */
function parseStrictBool(value: string | null, field: string): boolean {
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw fieldError(field, 'true veya false bekleniyor');
}

/** Katı pozitif tam sayı (üst sınırlı). */
function parseBoundedInt(
  value: string | null,
  field: string,
  { min, max, fallback }: { min: number; max: number; fallback: number },
): number {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) throw fieldError(field, 'tam sayı bekleniyor');
  const n = Number.parseInt(value, 10);
  if (n < min || n > max) {
    throw fieldError(field, `${min}..${max} aralığında olmalı`);
  }
  return n;
}

/**
 * §12.3 girdi doğrulaması. Bilinmeyen parametreler (boost, sponsorBoost,
 * priority, ...) REDDEDİLİR — istemci sponsor kontrolü YOK (§12.1).
 */
export function parseRecommendationQuery(
  searchParams: URLSearchParams,
): RecommendationQuery {
  for (const key of searchParams.keys()) {
    if (!ALLOWED_QUERY_PARAMS.has(key)) {
      throw fieldError(key, 'bilinmeyen parametre');
    }
  }

  const citySlugRaw = searchParams.get('citySlug');
  if (citySlugRaw === null) throw fieldError('citySlug', 'zorunlu parametre');
  const citySlug = validateCitySlug(citySlugRaw);

  const latRaw = searchParams.get('lat');
  const lngRaw = searchParams.get('lng');
  if (latRaw === null || lngRaw === null) {
    throw fieldError('lat,lng', 'zorunlu parametre');
  }
  const userLocation = {
    lat: validateLatitude(latRaw),
    lng: validateLongitude(lngRaw),
  };

  const typeRaw = searchParams.get('type');
  if (typeRaw === null) throw fieldError('type', 'zorunlu parametre');
  const type = validateEnumValue(typeRaw, 'type', RECOMMENDATION_TYPES);

  const radiusMeters = searchParams.has('radiusMeters')
    ? validateRadiusMeters(searchParams.get('radiusMeters'), MAX_RADIUS_METERS)
    : DEFAULT_RADIUS_METERS;

  const limit = parseBoundedInt(searchParams.get('limit'), 'limit', {
    min: 1,
    max: MAX_LIMIT,
    fallback: DEFAULT_LIMIT,
  });

  const lang = searchParams.has('lang')
    ? validateLangParam(searchParams.get('lang'))
    : DEFAULT_LANGUAGE;

  const openNowOnly = searchParams.has('openNowOnly')
    ? parseStrictBool(searchParams.get('openNowOnly'), 'openNowOnly')
    : false;
  const showSponsored = searchParams.has('showSponsored')
    ? parseStrictBool(searchParams.get('showSponsored'), 'showSponsored')
    : true;

  return {
    citySlug,
    userLocation,
    type,
    radiusMeters,
    limit,
    lang,
    openNowOnly,
    showSponsored,
  };
}

// ─────────────────────────── Açık saat yorumu ───────────────────────────

/**
 * Türkiye sabit UTC+03 (DST yok) — deterministik yerel saat.
 * openingHours Json alanı için KABUL EDİLEN güvenli biçimler (belgelenmiş
 * politika; bilinmeyen biçim → kapalı sayılır, fail-safe):
 *  - { "alwaysOpen": true }
 *  - { "mon": "09:00-23:00", "tue": ["09:00-13:00", "14:00-23:00"], ... }
 *    (kısa veya uzun gün adları; gece yarısını geçen aralık desteklenir)
 */
const ISTANBUL_OFFSET_MIN = 180;
const DAY_ALIASES: Readonly<Record<string, number>> = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};

function parseTimeRange(raw: string): [number, number] | null {
  const match = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const [, sh, sm, eh, em] = match;
  const start = Number(sh) * 60 + Number(sm);
  const end = Number(eh) * 60 + Number(em);
  if (start > 24 * 60 - 1 || end > 24 * 60) return null;
  return [start, end];
}

function extractDayRanges(hours: Record<string, unknown>, targetDay: number): string[] {
  for (const [key, value] of Object.entries(hours)) {
    if (DAY_ALIASES[key.toLowerCase()] === targetDay) {
      if (Array.isArray(value)) {
        return value.filter((v): v is string => typeof v === 'string');
      }
      if (typeof value === 'string') return [value];
      return [];
    }
  }
  return [];
}

export function isOpenNow(openingHours: unknown, now: Date): boolean {
  if (openingHours === null || typeof openingHours !== 'object' || Array.isArray(openingHours)) {
    return false;
  }
  const hours = openingHours as Record<string, unknown>;
  if (hours.alwaysOpen === true) return true;

  // Yerel İstanbul saati (UTC+3, DST yok)
  const local = new Date(now.getTime() + ISTANBUL_OFFSET_MIN * 60_000);
  const day = local.getUTCDay();
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();

  // Bugünün aralıkları
  for (const range of extractDayRanges(hours, day)) {
    const parsed = parseTimeRange(range);
    if (parsed === null) continue;
    const [start, end] = parsed;
    if (end >= start) {
      if (minutes >= start && minutes < end) return true;
    } else {
      // Gece yarısını geçen aralık (örn. 18:00-02:00): o gün start sonrası açık
      if (minutes >= start) return true;
    }
  }

  // Önceki günün gece yarısını aşan (overnight) aralıkları (örn. Cuma 18:00-02:00 → Cmt 00:30)
  const prevDay = (day + 6) % 7;
  for (const range of extractDayRanges(hours, prevDay)) {
    const parsed = parseTimeRange(range);
    if (parsed === null) continue;
    const [start, end] = parsed;
    if (end < start && minutes < end) {
      return true;
    }
  }

  return false;
}

// ─────────────────────────── Aday şekli ───────────────────────────

export interface RankingSponsorship {
  id: string;
  label: unknown;
  campaign?: unknown;
  active: boolean;
  startDate: Date;
  endDate: Date;
  priority: number;
  radiusMeters: number;
}

export interface RankingPlace {
  id: string;
  slug: string;
  name: unknown;
  category: string;
  lat: number;
  lng: number;
  openingHours: unknown;
  familyFriendly: boolean;
  outdoor: boolean;
  indoor: boolean;
  toilet: boolean;
  parking: boolean;
  sponsorships: RankingSponsorship[];
}

export interface RankedRecommendation {
  placeId: string;
  slug: string;
  name: string;
  category: string;
  lat: number;
  lng: number;
  /** Metre cinsinden (yuvarlanmış); negatif olamaz (§12.5). */
  distanceMeters: number;
  openNow: boolean;
  sponsored: boolean;
  /** Yalnızca sponsorlu sonuçta; çoklu dil etiketi (§12.9). */
  label?: string;
  sponsorshipId?: string;
  /** Debug/analitik amaçlı skor — PII içermez. */
  score: number;
}

// ─────────────────────────── §12.4 + §12.7 Sponsor uygunluğu ───────────────────────────

/**
 * Sponsor aktiflik kontrolü (§12.4): active===true && now>=startDate &&
 * now<=endDate. Boost için ek koşul (§12.7): distance <= sponsorship.radiusMeters
 * ve çözümlenebilir ZORUNLU etiket (§12.9/§21.4 — etiketsiz sponsor yok).
 */
export function findBoostEligibleSponsorship(
  place: RankingPlace,
  distanceMeters: number,
  now: Date,
  lang: LanguageCode,
): { sponsorship: RankingSponsorship; boost: number; label: string } | null {
  let best: { sponsorship: RankingSponsorship; boost: number; label: string } | null = null;
  for (const sponsorship of place.sponsorships) {
    if (!sponsorship.active) continue;
    if (now.getTime() < sponsorship.startDate.getTime()) continue;
    if (now.getTime() > sponsorship.endDate.getTime()) continue; // §21.7: expired → boost YOK
    if (distanceMeters > sponsorship.radiusMeters) continue; // §21.7: radius dışı → boost YOK
    const label = resolveTranslation(sponsorship.label, lang);
    if (label.length === 0) continue; // etiket çözümlenemiyor → sponsor gösterme
    const boost = computeSponsorBoost(sponsorship.priority);
    if (
      best === null ||
      boost > best.boost ||
      (boost === best.boost && sponsorship.priority > best.sponsorship.priority) ||
      (boost === best.boost &&
        sponsorship.priority === best.sponsorship.priority &&
        sponsorship.id < best.sponsorship.id)
    ) {
      best = { sponsorship, boost, label };
    }
  }
  return best;
}

/** §12.7: boost = baseSponsorBoost + priority * sponsorPriorityWeight (üst sınırlı). */
export function computeSponsorBoost(priority: number): number {
  const raw =
    SPONSOR_BOOST_PARAMS.baseSponsorBoost +
    priority * SPONSOR_BOOST_PARAMS.sponsorPriorityWeight;
  return Math.min(raw, SPONSOR_BOOST_PARAMS.maxSponsorBoost);
}

// ─────────────────────────── §12.6 Skorlama ───────────────────────────

/**
 * Organik skor (sponsor boost'suz):
 *   baseScore - distanceWeight*(d/radius) + openNowBonus + adminPriority*weight
 *   + categoryMatchBonus + featureBonus
 *
 * Yorumlanmış bileşenler (spec katsayı adlarını birebir uygular):
 *  - distance penalty: radius'a orantılı (0..distanceWeight), clamp'li.
 *  - adminPriority: Place şemasında admin priority alanı YOK → 0 (raporlandı;
 *    Site.priority tarihi içerik içindir, mekan sıralamasına KARİŞMAZ — §12.1).
 *  - categoryMatchBonus: türün birincil kategorisi (food→restaurant,
 *    break→cafe) ile eşleşme.
 *  - featureBonus: toilet veya parking olan mekan (erişilebilirlik sinyali).
 */
export function computeOrganicScore(
  place: RankingPlace,
  distanceMeters: number,
  radiusMeters: number,
  openNow: boolean,
  type: RecommendationType,
): number {
  const { baseScore, distanceWeight, openNowBonus, adminPriorityWeight,
    categoryMatchBonus, featureBonus } = RANKING_WEIGHTS;
  const adminPriority = 0; // Place şemasında yok — bkz. docstring
  const distanceRatio = Math.min(1, distanceMeters / radiusMeters);
  let score = baseScore - distanceWeight * distanceRatio;
  if (openNow) score += openNowBonus;
  score += adminPriority * adminPriorityWeight;
  if (place.category === PRIMARY_CATEGORY_BY_TYPE[type]) score += categoryMatchBonus;
  if (place.toilet || place.parking) score += featureBonus;
  return score;
}

// ─────────────────────────── §12.8 + §12.9 Seçim/yerleştirme ───────────────────────────

interface InternalCandidate {
  recommendation: Omit<
    RankedRecommendation,
    'sponsored' | 'label' | 'sponsorshipId' | 'score'
  >;
  /** Boost koşulları sağlanıyor mu (final seçim sponsor limitine bağlı). */
  sponsorship?: { id: string; label: string; boost: number };
  organicScore: number;
  sponsoredScore: number;
  distanceMeters: number;
  slug: string;
}

/** Deterministik sıralama: skor desc → mesafe asc → slug asc. */
function compareCandidates(a: InternalCandidate, b: InternalCandidate): number {
  if (b.sponsoredScore !== a.sponsoredScore) return b.sponsoredScore - a.sponsoredScore;
  if (a.distanceMeters !== b.distanceMeters) return a.distanceMeters - b.distanceMeters;
  return a.slug.localeCompare(b.slug);
}

/** §12.8: limit başına izin verilen azami sponsorlu sonuç sayısı. */
export function maxSponsoredForLimit(limit: number): number {
  return Math.min(
    SPONSOR_LIMITS.maxSponsoredResults,
    Math.floor(limit * SPONSOR_LIMITS.maxSponsoredRatio),
  );
}

/**
 * Sıralama + sponsor limitleri + yerleştirme (§12.6–§12.9).
 *
 * Yerleştirme: sponsorlu sonuçlar listenin başında (ilk 3 içinde; sayıları
 * zaten min(3, ⌊limit·0.3⌋) ile sınırlı) → organik sonuçlar. En yakın organik
 * sonuç her zaman listede kalır (§12.9 "en yakın organik sonuç gizlenmez").
 */
export function rankRecommendations(
  places: readonly RankingPlace[],
  query: RecommendationQuery,
  now: Date = new Date(),
): RankedRecommendation[] {
  const allowedCategories = new Set(ALLOWED_CATEGORIES_BY_TYPE[query.type]);

  const candidates: InternalCandidate[] = [];
  for (const place of places) {
    // §12.4 aday filtreleri (kategori where'de de uygulanır — savunma derinliği)
    if (!allowedCategories.has(place.category)) continue;

    const distance = haversineMeters(query.userLocation, {
      lat: place.lat,
      lng: place.lng,
    });
    if (distance > query.radiusMeters) continue; // §12.4: distance <= maxRadius

    const openNow = isOpenNow(place.openingHours, now);
    if (query.openNowOnly && !openNow) continue;

    const organicScore = computeOrganicScore(
      place,
      distance,
      query.radiusMeters,
      openNow,
      query.type,
    );

    const sponsored =
      query.showSponsored // §12.7/§21.7: showSponsored=false → sponsor YOK
        ? findBoostEligibleSponsorship(place, distance, now, query.lang)
        : null;

    candidates.push({
      recommendation: {
        placeId: place.id,
        slug: place.slug,
        name: resolveTranslation(place.name, query.lang),
        category: place.category,
        lat: place.lat,
        lng: place.lng,
        distanceMeters: Math.max(0, Math.round(distance)), // §12.5: negatif olamaz
        openNow,
      },
      ...(sponsored
        ? {
            sponsorship: {
              id: sponsored.sponsorship.id,
              label: sponsored.label,
              boost: sponsored.boost,
            },
          }
        : {}),
      organicScore,
      sponsoredScore: organicScore + (sponsored?.boost ?? 0),
      distanceMeters: distance,
      slug: place.slug,
    });
  }

  // Sponsor havuzu: boost'lu skorla yarışır.
  const sponsoredPool = candidates
    .filter((c) => c.sponsorship !== undefined)
    .sort(compareCandidates);
  const allowedSponsored = Math.min(maxSponsoredForLimit(query.limit), sponsoredPool.length);
  const selectedSponsored = sponsoredPool.slice(0, allowedSponsored);
  const selectedIds = new Set(selectedSponsored.map((c) => c.recommendation.placeId));

  // Organik havuz: sponsor boost'suz skor; sponsorlu seçilenler hariç.
  const organicPool = candidates
    .filter((c) => !selectedIds.has(c.recommendation.placeId))
    .sort((a, b) => {
      if (b.organicScore !== a.organicScore) return b.organicScore - a.organicScore;
      if (a.distanceMeters !== b.distanceMeters) return a.distanceMeters - b.distanceMeters;
      return a.slug.localeCompare(b.slug);
    });

  const organicSlots = Math.max(0, query.limit - selectedSponsored.length);
  const selectedOrganic = organicPool.slice(0, organicSlots);

  // §12.9: en yakın organik sonuç gizlenmez — listede değilse son slota yerleşir.
  if (organicPool.length > 0 && selectedOrganic.length > 0) {
    const nearestOrganic = organicPool.reduce((best, c) =>
      c.distanceMeters < best.distanceMeters ? c : best,
    );
    if (!selectedOrganic.includes(nearestOrganic)) {
      selectedOrganic[selectedOrganic.length - 1] = nearestOrganic;
    }
  }

  const finalOrder = [...selectedSponsored, ...selectedOrganic].slice(0, query.limit);
  const sponsoredFinalIds = new Set(
    selectedSponsored.map((c) => c.recommendation.placeId),
  );
  return finalOrder.map((c) => {
    // Sponsorlu işaret YALNIZCA sponsor slotuna seçilenlere yapışır; sponsor
    // limitine takılıp organik havuza düşen aday etiketsiz döner (§12.8/§12.9).
    const isSponsored = sponsoredFinalIds.has(c.recommendation.placeId);
    return {
      ...c.recommendation,
      sponsored: isSponsored,
      ...(isSponsored && c.sponsorship
        ? { label: c.sponsorship.label, sponsorshipId: c.sponsorship.id }
        : {}),
      score:
        Math.round(
          (isSponsored ? c.sponsoredScore : c.organicScore) * 100,
        ) / 100,
    };
  });
}

// ─────────────────────────── DB sorgusu (public yüzey) ───────────────────────────

/**
 * Yakın yemek/mola önerileri (§8.3 GET /api/recommendations/nearby).
 *
 * Yalnızca published mekan + published şehir (kanonik publishedPlacesWhere);
 * sponsorluklar bellekte tarih/kapsam kontrolünden geçer (§12.4/§12.7).
 * Tarihi içerik (Site) sorgulanMAZ — sponsorluk içerik sıralamasını
 * etkilemez (§12.1, §21.7).
 */
export async function getNearbyRecommendations(
  query: RecommendationQuery,
  now: Date = new Date(),
): Promise<
  | { ok: true; items: RankedRecommendation[] }
  | { ok: false; status: 404 }
> {
  const city = await findPublishedCityBySlug(query.citySlug);
  if (!city) return { ok: false, status: 404 };

  const places = await prisma.place.findMany({
    where: publishedPlacesWhere(city.id, {
      category: { in: [...ALLOWED_CATEGORIES_BY_TYPE[query.type]] },
    }),
    select: {
      id: true,
      slug: true,
      name: true,
      category: true,
      lat: true,
      lng: true,
      openingHours: true,
      familyFriendly: true,
      outdoor: true,
      indoor: true,
      toilet: true,
      parking: true,
      sponsorships: {
        where: { active: true },
        orderBy: [{ priority: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          label: true,
          campaign: true,
          active: true,
          startDate: true,
          endDate: true,
          priority: true,
          radiusMeters: true,
        },
      },
    },
    take: 500,
  });

  return { ok: true, items: rankRecommendations(places, query, now) };
}
