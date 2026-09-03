import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findFirst: vi.fn() },
    site: { findFirst: vi.fn() },
    siteRating: {
      aggregate: vi.fn(),
      findUnique: vi.fn(),
      upsert: vi.fn(),
      groupBy: vi.fn(),
    },
    userProgress: { create: vi.fn() },
    analyticsEvent: { create: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { GET, POST } from '@/app/api/cities/[citySlug]/sites/[siteSlug]/ratings/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const cityFindFirst = vi.mocked(prisma.city.findFirst);
const siteFindFirst = vi.mocked(prisma.site.findFirst);
const siteRatingAggregate = vi.mocked(prisma.siteRating.aggregate);
const siteRatingFindUnique = vi.mocked(prisma.siteRating.findUnique);
const siteRatingUpsert = vi.mocked(prisma.siteRating.upsert);

const PUBLISHED_CITY = {
  id: 'city-1',
  slug: 'iznik',
  name: { tr: 'İznik' },
  country: 'Türkiye',
  centerLat: 40.44,
  centerLng: 29.72,
  defaultZoom: 15,
  boundingBox: {},
  supportedLangs: ['tr', 'en'],
  defaultLang: 'tr',
  coverImage: null,
  themeColor: null,
  publishedAt: new Date(),
};

const PUBLISHED_SITE = {
  id: 'site-1',
  slug: 'ayasofya',
  published: true,
  deletedAt: null,
  cityId: 'city-1',
};

const RATING_AGGREGATE = {
  _avg: { score: 4.2 },
  _count: 15,
};

const USER_RATING = { score: 4 };

function createRequest(
  method: 'GET' | 'POST',
  path: string,
  body?: Record<string, unknown>,
): NextRequest {
  const url = `http://localhost${path}`;
  if (method === 'POST') {
    return new NextRequest(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : null,
    });
  }
  return new NextRequest(url, { method: 'GET' });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimitStoreForTests();
});

describe('GET /api/cities/{citySlug}/sites/{siteSlug}/ratings', () => {
  it('returns rating stats for a published site with anonymousId', async () => {
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    siteFindFirst.mockResolvedValue(PUBLISHED_SITE as never);
    siteRatingAggregate.mockResolvedValue(RATING_AGGREGATE as never);
    siteRatingFindUnique.mockResolvedValue(USER_RATING as never);

    const request = createRequest(
      'GET',
      '/api/cities/iznik/sites/ayasofya/ratings?anonymousId=550e8400-e29b-41d4-a716-446655440000',
    );
    const response = await GET(request, {
      params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'ayasofya' }),
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.average).toBe(4.2);
    expect(body.count).toBe(15);
    expect(body.userScore).toBe(4);
  });

  it('returns rating stats for a published site without anonymousId', async () => {
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    siteFindFirst.mockResolvedValue(PUBLISHED_SITE as never);
    siteRatingAggregate.mockResolvedValue(RATING_AGGREGATE as never);

    const request = createRequest('GET', '/api/cities/iznik/sites/ayasofya/ratings');
    const response = await GET(request, {
      params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'ayasofya' }),
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.average).toBe(4.2);
    expect(body.count).toBe(15);
    expect(body.userScore).toBeNull();
  });

  it('returns null average when no ratings exist', async () => {
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    siteFindFirst.mockResolvedValue(PUBLISHED_SITE as never);
    siteRatingAggregate.mockResolvedValue({ _avg: { score: null }, _count: 0 } as never);

    const request = createRequest('GET', '/api/cities/iznik/sites/ayasofya/ratings');
    const response = await GET(request, {
      params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'ayasofya' }),
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.average).toBeNull();
    expect(body.count).toBe(0);
  });

  it('returns 404 for unpublished site (fail-closed)', async () => {
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    siteFindFirst.mockResolvedValue(null as never); // not found → unpublished

    const request = createRequest('GET', '/api/cities/iznik/sites/unpublished-site/ratings');
    const response = await GET(request, {
      params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'unpublished-site' }),
    });

    expect(response.status).toBe(404);
    const body = (await response.json()) as Record<string, unknown>;
    expect((body as { error: { code: string } }).error.code).toBe('NOT_FOUND');
  });

  it('returns 404 for unpublished city', async () => {
    cityFindFirst.mockResolvedValue(null as never);

    const request = createRequest('GET', '/api/cities/unknown/sites/ayasofya/ratings');
    const response = await GET(request, {
      params: Promise.resolve({ citySlug: 'unknown', siteSlug: 'ayasofya' }),
    });

    expect(response.status).toBe(404);
  });

  it('returns 405 for wrong HTTP method', async () => {
    const request = new NextRequest('http://localhost/api/cities/iznik/sites/ayasofya/ratings', {
      method: 'PUT',
    });
    const response = await GET(request, {
      params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'ayasofya' }),
    });

    expect(response.status).toBe(405);
  });
});

describe('POST /api/cities/{citySlug}/sites/{siteSlug}/ratings', () => {
  it('creates a rating for a published site', async () => {
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    siteFindFirst.mockResolvedValue(PUBLISHED_SITE as never);
    siteRatingUpsert.mockResolvedValue({ id: 'rating-1', siteId: 'site-1', anonymousId: 'anon-1', score: 5, createdAt: new Date(), updatedAt: new Date() } as never);
    siteRatingAggregate.mockResolvedValue({
      _avg: { score: 4.5 },
      _count: 1,
    } as never);
    siteRatingFindUnique.mockResolvedValue({ score: 5 } as never);

    const request = createRequest('POST', '/api/cities/iznik/sites/ayasofya/ratings', {
      anonymousId: '550e8400-e29b-41d4-a716-446655440000',
      score: 5,
    });

    const response = await POST(request, {
      params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'ayasofya' }),
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.average).toBe(4.5);
    expect(body.count).toBe(1);
    expect(body.userScore).toBe(5);

    // Verify upsert was called with correct params
    expect(siteRatingUpsert).toHaveBeenCalledWith({
      where: { siteId_anonymousId: { siteId: 'site-1', anonymousId: '550e8400-e29b-41d4-a716-446655440000' } },
      create: { siteId: 'site-1', anonymousId: '550e8400-e29b-41d4-a716-446655440000', score: 5 },
      update: { score: 5 },
    });
  });

  it('updates an existing rating (upsert)', async () => {
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    siteFindFirst.mockResolvedValue(PUBLISHED_SITE as never);
    siteRatingUpsert.mockResolvedValue({ id: 'rating-1', siteId: 'site-1', anonymousId: 'anon-1', score: 3, createdAt: new Date(), updatedAt: new Date() } as never);
    siteRatingAggregate.mockResolvedValue({
      _avg: { score: 3.8 },
      _count: 10,
    } as never);
    siteRatingFindUnique.mockResolvedValue({ score: 3 } as never);

    const request = createRequest('POST', '/api/cities/iznik/sites/ayasofya/ratings', {
      anonymousId: '550e8400-e29b-41d4-a716-446655440000',
      score: 3,
    });

    const response = await POST(request, {
      params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'ayasofya' }),
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.average).toBe(3.8);
    expect(body.count).toBe(10);
    expect(body.userScore).toBe(3);
  });

  it('returns 400 for invalid score (0)', async () => {
    const request = createRequest('POST', '/api/cities/iznik/sites/ayasofya/ratings', {
      anonymousId: '550e8400-e29b-41d4-a716-446655440000',
      score: 0,
    });

    const response = await POST(request, {
      params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'ayasofya' }),
    });

    expect(response.status).toBe(400);
  });

  it('returns 400 for invalid score (6)', async () => {
    const request = createRequest('POST', '/api/cities/iznik/sites/ayasofya/ratings', {
      anonymousId: '550e8400-e29b-41d4-a716-446655440000',
      score: 6,
    });

    const response = await POST(request, {
      params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'ayasofya' }),
    });

    expect(response.status).toBe(400);
  });

  it('returns 400 for non-integer score', async () => {
    const request = createRequest('POST', '/api/cities/iznik/sites/ayasofya/ratings', {
      anonymousId: '550e8400-e29b-41d4-a716-446655440000',
      score: 'abc',
    });

    const response = await POST(request, {
      params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'ayasofya' }),
    });

    expect(response.status).toBe(400);
  });

  it('returns 400 for missing anonymousId', async () => {
    const request = createRequest('POST', '/api/cities/iznik/sites/ayasofya/ratings', {
      score: 4,
    });

    const response = await POST(request, {
      params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'ayasofya' }),
    });

    expect(response.status).toBe(400);
  });

  it('returns 400 for unknown fields', async () => {
    const request = createRequest('POST', '/api/cities/iznik/sites/ayasofya/ratings', {
      anonymousId: '550e8400-e29b-41d4-a716-446655440000',
      score: 4,
      extraField: 'evil',
    });

    const response = await POST(request, {
      params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'ayasofya' }),
    });

    expect(response.status).toBe(400);
  });

  it('returns 404 for unpublished site', async () => {
    cityFindFirst.mockResolvedValue(PUBLISHED_CITY as never);
    siteFindFirst.mockResolvedValue(null as never);

    const request = createRequest('POST', '/api/cities/iznik/sites/unpublished/ratings', {
      anonymousId: '550e8400-e29b-41d4-a716-446655440000',
      score: 4,
    });

    const response = await POST(request, {
      params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'unpublished' }),
    });

    expect(response.status).toBe(404);
  });

  it('returns 405 for GET on POST handler', async () => {
    // Call POST handler with GET method — should fail before body parse
    const request = new NextRequest('http://localhost/api/cities/iznik/sites/ayasofya/ratings', {
      method: 'GET',
    });

    const response = await POST(request, {
      params: Promise.resolve({ citySlug: 'iznik', siteSlug: 'ayasofya' }),
    });

    expect(response.status).toBe(405);
  });
});