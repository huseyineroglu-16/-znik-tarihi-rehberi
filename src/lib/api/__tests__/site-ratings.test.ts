import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    site: { findFirst: vi.fn(), findMany: vi.fn() },
    siteRating: {
      aggregate: vi.fn(),
      findUnique: vi.fn(),
      groupBy: vi.fn(),
    },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { getSiteRatingStats, getSiteRatingStatsBatch } from '@/lib/api/site-ratings';

const siteFindFirst = vi.mocked(prisma.site.findFirst);
const siteFindMany = vi.mocked(prisma.site.findMany);
const siteRatingAggregate = vi.mocked(prisma.siteRating.aggregate);
const siteRatingFindUnique = vi.mocked(prisma.siteRating.findUnique);
const siteRatingGroupBy = vi.mocked(prisma.siteRating.groupBy);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('getSiteRatingStats', () => {
  it('returns rating stats for a published site with user score', async () => {
    siteFindFirst.mockResolvedValue({ id: 'site-1' } as never);
    siteRatingAggregate.mockResolvedValue({
      _avg: { score: 4.2 },
      _count: 15,
    } as never);
    siteRatingFindUnique.mockResolvedValue({ score: 5 } as never);

    const result = await getSiteRatingStats('site-1', 'anon-1');

    expect(result).not.toBeNull();
    expect(result!.average).toBe(4.2);
    expect(result!.count).toBe(15);
    expect(result!.userScore).toBe(5);
  });

  it('returns rating stats for a published site without user score', async () => {
    siteFindFirst.mockResolvedValue({ id: 'site-1' } as never);
    siteRatingAggregate.mockResolvedValue({
      _avg: { score: 3.5 },
      _count: 8,
    } as never);

    const result = await getSiteRatingStats('site-1');

    expect(result).not.toBeNull();
    expect(result!.average).toBe(3.5);
    expect(result!.count).toBe(8);
    expect(result!.userScore).toBeNull();
  });

  it('returns null average when no ratings exist', async () => {
    siteFindFirst.mockResolvedValue({ id: 'site-1' } as never);
    siteRatingAggregate.mockResolvedValue({
      _avg: { score: null },
      _count: 0,
    } as never);

    const result = await getSiteRatingStats('site-1');

    expect(result).not.toBeNull();
    expect(result!.average).toBeNull();
    expect(result!.count).toBe(0);
    expect(result!.userScore).toBeNull();
  });

  it('returns null for unpublished site (fail-closed)', async () => {
    siteFindFirst.mockResolvedValue(null as never);

    const result = await getSiteRatingStats('unpublished-site');

    expect(result).toBeNull();
    expect(siteRatingAggregate).not.toHaveBeenCalled();
  });

  it('rounds average to one decimal place', async () => {
    siteFindFirst.mockResolvedValue({ id: 'site-1' } as never);
    siteRatingAggregate.mockResolvedValue({
      _avg: { score: 3.55555 },
      _count: 3,
    } as never);

    const result = await getSiteRatingStats('site-1');

    expect(result!.average).toBe(3.6); // 3.55555 → 3.6
  });

  it('handles average of 3.44444 → 3.4', async () => {
    siteFindFirst.mockResolvedValue({ id: 'site-1' } as never);
    siteRatingAggregate.mockResolvedValue({
      _avg: { score: 3.44444 },
      _count: 3,
    } as never);

    const result = await getSiteRatingStats('site-1');

    expect(result!.average).toBe(3.4);
  });
});

describe('getSiteRatingStatsBatch', () => {
  it('returns rating stats for multiple published sites', async () => {
    siteRatingGroupBy.mockResolvedValue([
      { siteId: 'site-1', _avg: { score: 4.5 }, _count: 10 },
      { siteId: 'site-2', _avg: { score: 3.0 }, _count: 5 },
    ] as never);

    const result = await getSiteRatingStatsBatch(['site-1', 'site-2']);

    expect(result.size).toBe(2);
    expect(result.get('site-1')).toEqual({ average: 4.5, count: 10 });
    expect(result.get('site-2')).toEqual({ average: 3.0, count: 5 });
  });

  it('returns empty map for empty input', async () => {
    const result = await getSiteRatingStatsBatch([]);

    expect(result.size).toBe(0);
    expect(siteRatingGroupBy).not.toHaveBeenCalled();
  });

  it('returns sites with no ratings as missing from map', async () => {
    siteRatingGroupBy.mockResolvedValue([
      { siteId: 'site-1', _avg: { score: 4.5 }, _count: 10 },
    ] as never);

    const result = await getSiteRatingStatsBatch(['site-1', 'site-2']);

    expect(result.get('site-1')).toEqual({ average: 4.5, count: 10 });
    expect(result.get('site-2')).toBeUndefined(); // no ratings → not in map
  });
});