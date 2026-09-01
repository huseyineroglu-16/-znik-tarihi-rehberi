import { describe, expect, it } from 'vitest';
import {
  extractList,
  extractPagination,
  toAdminAuditLogRow,
  toAdminMediaRow,
  toAdminRouteRow,
} from '../types';

/**
 * Savunmacı DTO ayrıştırma testleri (spec §8.4 zarf sözleşmeleri).
 *
 * Backend liste uçlarının GERÇEK zarf şekilleri:
 *  - audit-logs  → { logs, pagination }
 *  - sites       → { sites, pagination }
 *  - places      → { places, pagination }
 *  - routes      → { routes, pagination }
 *  - media/{type} → { media, page, pageSize, totalPages }
 * Eski genel zarflar ({ items } / { data }) ve düz dizi de desteklenir;
 * bilinmeyen şekil → boş dizi (fail-safe görüntüleme, veri UYDURULMAZ).
 */

describe('extractList — backend zarf anahtarları', () => {
  it('{ logs } zarfını okur (audit-logs)', () => {
    expect(extractList({ logs: [{ id: '1' }], pagination: { page: 1 } })).toEqual([{ id: '1' }]);
  });

  it('{ sites } zarfını okur', () => {
    expect(extractList({ sites: [{ id: 's1' }], pagination: {} })).toEqual([{ id: 's1' }]);
  });

  it('{ places } zarfını okur', () => {
    expect(extractList({ places: [{ id: 'p1' }] })).toEqual([{ id: 'p1' }]);
  });

  it('{ routes } zarfını okur', () => {
    expect(extractList({ routes: [{ id: 'r1' }] })).toEqual([{ id: 'r1' }]);
  });

  it('{ media } zarfını okur (media/{type} liste ucu)', () => {
    expect(
      extractList({ media: [{ id: 'm1' }], page: 1, pageSize: 20, totalPages: 1 }),
    ).toEqual([{ id: 'm1' }]);
  });

  it('genel zarflar ve düz dizi de desteklenir (savunmacı)', () => {
    expect(extractList([{ a: 1 }])).toEqual([{ a: 1 }]);
    expect(extractList({ items: [{ b: 2 }] })).toEqual([{ b: 2 }]);
    expect(extractList({ data: [{ c: 3 }] })).toEqual([{ c: 3 }]);
  });

  it('bilinmeyen şekil → boş dizi (fail-safe)', () => {
    expect(extractList(null)).toEqual([]);
    expect(extractList('metin')).toEqual([]);
    expect(extractList({ unexpected: [1] })).toEqual([]);
    expect(extractList({ logs: 'dizi-degil' })).toEqual([]);
  });
});

describe('extractPagination — sayfalama zarfı', () => {
  it('{ pagination } zarfını güvenli okur', () => {
    expect(
      extractPagination({ logs: [], pagination: { page: 2, pageSize: 20, total: 41, totalPages: 3 } }),
    ).toEqual({ page: 2, pageSize: 20, total: 41, totalPages: 3 });
  });

  it('page/pageSize zorunlu — eksikse null', () => {
    expect(extractPagination({ pagination: { total: 5 } })).toBeNull();
    expect(extractPagination({ pagination: { page: '1', pageSize: 20 } })).toBeNull();
  });

  it('total/totalPages eksikse 0 fallback; zarf yoksa null', () => {
    expect(extractPagination({ pagination: { page: 1, pageSize: 10 } })).toEqual({
      page: 1,
      pageSize: 10,
      total: 0,
      totalPages: 0,
    });
    expect(extractPagination({})).toBeNull();
    expect(extractPagination(null)).toBeNull();
  });
});

describe('satır DTO\'ları — savunmacı alan okuma', () => {
  it('toAdminAuditLogRow backend alanlarını okur; bozuk satırda null', () => {
    const row = toAdminAuditLogRow({
      id: 'log-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      actorId: 'user-1',
      action: 'publish',
      entityType: 'site',
      entityId: 'site-1',
      cityId: 'city-1',
      result: 'success',
    });
    expect(row).not.toBeNull();
    expect(row?.action).toBe('publish');
    expect(row?.result).toBe('success');
    expect(toAdminAuditLogRow({ id: '' , action: 'x' })).toBeNull();
    expect(toAdminAuditLogRow('garbage')).toBeNull();
  });

  it('toAdminMediaRow name/title fallback ve durum alanları', () => {
    const row = toAdminMediaRow({
      id: 'm1',
      title: { tr: 'Ses 1' },
      published: true,
      moderationStatus: 'APPROVED',
      malwareScanStatus: 'CLEAN',
    });
    expect(row).not.toBeNull();
    expect(row?.title).toBe('Ses 1');
    expect(row?.published).toBe(true);
    expect(row?.moderationStatus).toBe('APPROVED');
    expect(toAdminMediaRow({ id: '' })).toBeNull();
  });

  it('toAdminRouteRow ROUTE_LIST_SELECT şeklini okur (name/tr, _count.stops)', () => {
    const row = toAdminRouteRow({
      id: 'route-1',
      cityId: 'city-1',
      slug: 'bizans-maketleri',
      name: { tr: 'Bizans Maketleri', en: 'Byzantine Models' },
      theme: 'tarih',
      transport: 'walking',
      durationMin: 90,
      difficulty: 'orta',
      accessible: true,
      featured: false,
      published: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z',
      _count: { stops: 4 },
    });
    expect(row).not.toBeNull();
    expect(row?.name).toBe('Bizans Maketleri');
    expect(row?.cityId).toBe('city-1');
    expect(row?.theme).toBe('tarih');
    expect(row?.transport).toBe('walking');
    expect(row?.durationMin).toBe(90);
    expect(row?.published).toBe(true);
    expect(row?.stopCount).toBe(4);
  });

  it('toAdminRouteRow savunmacı: null/theme, _count eksik, bozuk satır', () => {
    const sparse = toAdminRouteRow({
      id: 'route-2',
      slug: 'sipahiler',
      name: { en: 'Sipahis' },
      transport: 'BIKE',
    });
    expect(sparse).not.toBeNull();
    expect(sparse?.theme).toBeNull();
    expect(sparse?.durationMin).toBeNull();
    expect(sparse?.difficulty).toBeNull();
    expect(sparse?.cityId).toBeNull();
    expect(sparse?.published).toBe(false);
    expect(sparse?.stopCount).toBe(0);
    // transport default'u normalize edilir (ListManager .toLowerCase() kullanır)
    expect(sparse?.transport).toBe('BIKE');
    // id/slug zorunlu — eksikse null (veri UYDURULMAZ)
    expect(toAdminRouteRow({ id: '', slug: 'x' })).toBeNull();
    expect(toAdminRouteRow({ id: 'x', slug: '' })).toBeNull();
    expect(toAdminRouteRow('garbage')).toBeNull();
    expect(toAdminRouteRow({ id: 'x', slug: 'y', _count: 'bozuk' })?.stopCount).toBe(0);
  });
});
