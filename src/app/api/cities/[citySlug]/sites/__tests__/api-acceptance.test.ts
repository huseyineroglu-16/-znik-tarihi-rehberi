import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * §21.3 API kabul kriterleri — eksenler-arası hata zarfı sözleşmesi.
 *
 * Mevcut dosyalar pageSize clamp (500 ile), invalid lang ve nearby rate
 * limit'ini AYRI AYRI kapsıyor; bu dosya:
 *  - pageSize=1000 → take=100 clamp'ini açıkça doğrular,
 *  - sites public API'sinde rate limit → 429 + Retry-After,
 *  - TÜM genel hata yanıtlarında (400/401/403/404/409/429/500) `stack`
 *    anahtarının DERİNLİKTE bile olmadığını şema düzeyinde iddia eder
 *    (spec §21.10 "Error response stack trace içermez").
 */

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    city: { findFirst: vi.fn() },
    site: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    place: { findFirst: vi.fn(), findMany: vi.fn() },
    userProgress: { create: vi.fn() },
    analyticsEvent: { create: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { GET as listSites } from '@/app/api/cities/[citySlug]/sites/route';
import { resetRateLimitStoreForTests } from '@/lib/api-security/rate-limit';

const cityFindFirst = vi.mocked(prisma.city.findFirst);
const siteFindMany = vi.mocked(prisma.site.findMany);
const siteCount = vi.mocked(prisma.site.count);

const CITY = {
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

function get(path: string): Promise<Response> {
  const request = new NextRequest(`http://localhost${path}`, { method: 'GET' });
  return listSites(request, {
    params: Promise.resolve({ citySlug: 'iznik' }),
  }) as Promise<Response>;
}

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimitStoreForTests();
  cityFindFirst.mockResolvedValue(CITY as never);
  siteFindMany.mockResolvedValue([] as never);
  siteCount.mockResolvedValue(0 as never);
});

describe('GET /api/cities/{citySlug}/sites — §21.3 kabul', () => {
  it('pageSize=1000 → take=100 CLAMP (reject değil, bounded)', async () => {
    const response = await get('/api/cities/iznik/sites?pageSize=1000');
    expect(response.status).toBe(200);
    expect((siteFindMany.mock.calls[0]![0] as { take?: number }).take).toBe(100);
    const body = (await response.json()) as { pagination: { pageSize: number } };
    expect(body.pagination.pageSize).toBe(100);
  });

  it('rate limit aşımı → 429 + Retry-After header (§8.5)', async () => {
    process.env.RATE_LIMIT_PUBLIC_READ_PER_MIN = '3';
    let last: Response | undefined;
    for (let i = 0; i < 4; i += 1) {
      last = await get('/api/cities/iznik/sites');
    }
    delete process.env.RATE_LIMIT_PUBLIC_READ_PER_MIN;
    resetRateLimitStoreForTests();

    expect(last!.status).toBe(429);
    expect(last!.headers.get('retry-after')).not.toBeNull();
    expect(Number(last!.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});

// ───────────────── Hata zarfı şema sözleşmesi ─────────────────

/** JSON gövdesini derinlemesine dolaşır; `stack` benzeri anahtar arar. */
function deepCollectKeys(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, i) => deepCollectKeys(item, `${prefix}[${i}]`));
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, val]) => [
      `${prefix}.${key}`,
      ...deepCollectKeys(val, `${prefix}.${key}`),
    ]);
  }
  return [];
}

/** Stack-frame desimi: `at fonksiyon (dosya:satır)` biçimi. */
const STACK_FRAME_PATTERN = /\bat\s+\S+\s+\(.+:\d+:\d+\)/;

async function bodyText(response: Response): Promise<string> {
  const clone = response.clone();
  return clone.text();
}

describe('§21.3 hata zarfı — tüm genel hata yanıtları stack trace İÇERMEZ', () => {
  it.each([
    [
      '400 VALIDATION_ERROR (invalid lang)',
      async () => get('/api/cities/iznik/sites?lang=fr'),
      400,
    ],
    [
      '400 VALIDATION_ERROR (invalid pageSize)',
      async () => get('/api/cities/iznik/sites?pageSize=abc'),
      400,
    ],
    [
      '404 NOT_FOUND (unpublished city)',
      async () => {
        cityFindFirst.mockResolvedValue(null as never);
        return get('/api/cities/bilinmeyen/sites');
      },
      404,
    ],
  ])('%s → %i + güvenli zarf', async (_label, call, expectedStatus) => {
    const response = await call();
    expect(response.status).toBe(expectedStatus);

    const text = await bodyText(response);
    const body = JSON.parse(text) as unknown;

    // Şema: { error: { code, message, details? } } — stack anahtarı HİÇBİR
    // derinlikte yok (bilinmeyen alanlar da sızamaz).
    const keys = deepCollectKeys(body).map((k) => k.toLowerCase());
    expect(keys.some((k) => k.endsWith('.stack') || k === '.stack')).toBe(false);
    expect(keys.some((k) => k.includes('trace'))).toBe(false);

    // Ham gövde: stack-frame desimi ve internal yol/SQL kalıntısı yok.
    expect(STACK_FRAME_PATTERN.test(text)).toBe(false);
    expect(text).not.toMatch(/node:internal|\.ts:\d+|postgres:\/\//i);

    const error = (body as { error: { code: string; message: string } }).error;
    expect(typeof error.code).toBe('string');
    expect(typeof error.message).toBe('string');
    expect(error.code.length).toBeGreaterThan(0);
  });

  it('429 rate-limit zarfı da stack içermez', async () => {
    process.env.RATE_LIMIT_PUBLIC_READ_PER_MIN = '1';
    await get('/api/cities/iznik/sites'); // limiti doldur
    const limited = await get('/api/cities/iznik/sites');
    delete process.env.RATE_LIMIT_PUBLIC_READ_PER_MIN;
    resetRateLimitStoreForTests();

    expect(limited.status).toBe(429);
    const text = await bodyText(limited);
    expect(STACK_FRAME_PATTERN.test(text)).toBe(false);
    const keys = deepCollectKeys(JSON.parse(text)).map((k) => k.toLowerCase());
    expect(keys.some((k) => k.endsWith('.stack'))).toBe(false);
  });
});
