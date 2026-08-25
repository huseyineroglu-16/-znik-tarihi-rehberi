import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findFirst: vi.fn() },
    place: { findFirst: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { GET } from '@/app/api/cities/[citySlug]/places/[placeSlug]/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const cityFindFirst = vi.mocked(prisma.city.findFirst);
const placeFindFirst = vi.mocked(prisma.place.findFirst);

const CITY = { id: 'city-1', slug: 'iznik', supportedLangs: ['tr'], defaultLang: 'tr', name: { tr: 'İznik' } };

const PLACE = {
  slug: 'kafe',
  name: { tr: 'Kafe' },
  category: 'cafe',
  tags: [],
  description: null,
  lat: 40.4,
  lng: 29.7,
  address: null,
  phone: null,
  website: null,
  menuUrl: null,
  instagram: null,
  priceLevel: null,
  openingHours: null,
  images: ['https://cdn.example.test/good.jpg', 'https://evil.example/bad.jpg'],
  accessibility: null,
  familyFriendly: true,
  outdoor: false,
  indoor: true,
  toilet: false,
  parking: false,
};

describe('GET place detail media allowlist', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.example.test');
    resetRateLimitStoreForTests();
    cityFindFirst.mockResolvedValue(CITY as never);
    placeFindFirst.mockResolvedValue(PLACE as never);
  });

  it('images alanında yalnızca allowlisted CDN URL döner', async () => {
    const response = await GET(
      new NextRequest('http://localhost/api/cities/iznik/places/kafe'),
      { params: Promise.resolve({ citySlug: 'iznik', placeSlug: 'kafe' }) },
    );
    const body = (await response.json()) as { place: { images: string[] } };
    expect(response.status).toBe(200);
    expect(body.place.images).toEqual(['https://cdn.example.test/good.jpg']);
  });
});
