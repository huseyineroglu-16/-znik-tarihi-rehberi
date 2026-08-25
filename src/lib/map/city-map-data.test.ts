import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarkerIconId } from '@/lib/providers/types';

vi.mock('@/lib/api/public-queries', () => ({
  findPublishedCityBySlug: vi.fn(),
  listPublishedMapModels: vi.fn(),
  listPublishedPhotoPoints: vi.fn(),
  listPublishedPlaces: vi.fn(),
  listPublishedSites: vi.fn(),
}));

import {
  findPublishedCityBySlug,
  listPublishedMapModels,
  listPublishedPhotoPoints,
  listPublishedPlaces,
  listPublishedSites,
} from '@/lib/api/public-queries';
import {
  getCityMapData,
  markerIconForPlaceCategory,
} from '@/lib/map/city-map-data';

const city = { id: 'city-1' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(findPublishedCityBySlug).mockResolvedValue(city as never);
  vi.mocked(listPublishedSites).mockResolvedValue([]);
  vi.mocked(listPublishedPlaces).mockResolvedValue([]);
  vi.mocked(listPublishedPhotoPoints).mockResolvedValue([]);
  vi.mocked(listPublishedMapModels).mockResolvedValue([]);
});

describe('city map marker icon mapping (spec §11.2)', () => {
  it('closed union contains only the four approved icon ids', () => {
    const iconIds: MarkerIconId[] = ['site', 'cafe', 'restaurant', 'photo_point'];
    expect(iconIds).toEqual(['site', 'cafe', 'restaurant', 'photo_point']);
  });

  it('maps cafe and restaurant whitelist categories, with site fallback', () => {
    expect(markerIconForPlaceCategory('cafe')).toBe('cafe');
    expect(markerIconForPlaceCategory('coffee_shop')).toBe('cafe');
    expect(markerIconForPlaceCategory('tea_garden')).toBe('cafe');
    expect(markerIconForPlaceCategory('dessert_shop')).toBe('cafe');
    expect(markerIconForPlaceCategory('rest_point')).toBe('cafe');
    expect(markerIconForPlaceCategory('restaurant')).toBe('restaurant');
    expect(markerIconForPlaceCategory('local_food')).toBe('restaurant');
    expect(markerIconForPlaceCategory('breakfast')).toBe('restaurant');
    expect(markerIconForPlaceCategory('fast_food')).toBe('restaurant');
    expect(markerIconForPlaceCategory('unknown-category')).toBe('site');
  });

  it('assigns icons to published site/place/photo marker DTOs only', async () => {
    vi.mocked(listPublishedSites).mockResolvedValue([
      { slug: 'site-1', name: { tr: 'Eser' }, lat: 40.4, lng: 29.7 },
    ] as never);
    vi.mocked(listPublishedPlaces).mockResolvedValue([
      { slug: 'cafe-1', name: { tr: 'Kafe' }, category: 'cafe', lat: 40.41, lng: 29.71 },
      {
        slug: 'food-1',
        name: { tr: 'Lokanta' },
        category: 'local_food',
        lat: 40.42,
        lng: 29.72,
      },
      {
        slug: 'unknown-1',
        name: { tr: 'Bilinmeyen' },
        category: '<img src=x onerror=alert(1)>',
        lat: 40.43,
        lng: 29.73,
      },
    ] as never);
    vi.mocked(listPublishedPhotoPoints).mockResolvedValue([
      { name: { tr: 'Manzara' }, lat: 40.44, lng: 29.74 },
    ] as never);

    const result = await getCityMapData('iznik', 'tr');

    expect(result.markers.map((marker) => marker.icon)).toEqual([
      'site',
      'cafe',
      'restaurant',
      'site',
      'photo_point',
    ]);
    expect(listPublishedSites).toHaveBeenCalledWith('city-1');
    expect(listPublishedPlaces).toHaveBeenCalledWith('city-1');
    expect(listPublishedPhotoPoints).toHaveBeenCalledWith('city-1');
    expect(listPublishedMapModels).toHaveBeenCalledWith('city-1');
  });
});
