import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findFirst: vi.fn(), findMany: vi.fn() },
    site: { findFirst: vi.fn(), findMany: vi.fn() },
    routeTemplate: { findFirst: vi.fn(), findMany: vi.fn() },
    place: { findFirst: vi.fn(), findMany: vi.fn() },
    photoPoint: { findMany: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import sitemap from '@/app/sitemap';

const cityFindMany = vi.mocked(prisma.city.findMany);
const siteFindMany = vi.mocked(prisma.site.findMany);
const routeFindMany = vi.mocked(prisma.routeTemplate.findMany);

/**
 * Sitemap — spec §13.4: yalnız published içerik; admin route'ları girmez;
 * URL'ler yalnız trusted host'tan; DB hatasında safe error (boş liste).
 */

const CITY_ROW = { slug: 'iznik', updatedAt: new Date('2026-01-01T00:00:00Z') };
const SITE_ROW = {
  slug: 'yesil-cami',
  updatedAt: new Date('2026-01-02T00:00:00Z'),
  city: { slug: 'iznik' },
};
const ROUTE_ROW = {
  slug: 'surlar-turu',
  updatedAt: new Date('2026-01-03T00:00:00Z'),
  city: { slug: 'iznik' },
};

describe('sitemap (spec §13.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    cityFindMany.mockResolvedValue([CITY_ROW] as never);
    siteFindMany.mockResolvedValue([SITE_ROW] as never);
    routeFindMany.mockResolvedValue([ROUTE_ROW] as never);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('published şehir + eser + rota girişleri trusted originden üretilir', async () => {
    const entries = await sitemap();
    const urls = entries.map((entry) => entry.url);
    expect(urls).toContain('https://iznik.example/iznik');
    expect(urls).toContain('https://iznik.example/iznik/eser/yesil-cami');
    expect(urls).toContain('https://iznik.example/iznik/rota/surlar-turu');
    // Admin/internal route ASLA girmez
    expect(urls.some((url) => url.includes('/admin'))).toBe(false);
    expect(urls.some((url) => url.includes('/api'))).toBe(false);
  });

  it('tüm sorgular kanonik published where kullanır (draft sızma yok)', async () => {
    await sitemap();
    expect((cityFindMany.mock.calls[0]![0] as { where: unknown }).where).toEqual({
      published: true,
    });
    expect((siteFindMany.mock.calls[0]![0] as { where: unknown }).where).toEqual({
      published: true,
      deletedAt: null,
      city: { published: true },
    });
    expect((routeFindMany.mock.calls[0]![0] as { where: unknown }).where).toEqual({
      published: true,
      city: { published: true },
    });
  });

  it('env tanımsızsa GÜVENLİ BOŞ sitemap — user-controlled URL üretilmez', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    const entries = await sitemap();
    expect(entries).toEqual([]);
    expect(cityFindMany).not.toHaveBeenCalled();
  });

  it('env http ise güvenilmez → boş sitemap', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://insecure.example');
    expect(await sitemap()).toEqual([]);
  });

  it('DB erişilemezse hata sızmaz — boş liste (safe error)', async () => {
    cityFindMany.mockRejectedValue(new Error('db down') as never);
    const entries = await sitemap();
    expect(entries).toEqual([]);
  });
});
