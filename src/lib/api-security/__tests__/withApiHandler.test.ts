import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { withApiHandler } from '../withApiHandler';
import { ApiError } from '../safeError';
import { resetRateLimitStoreForTests } from '../rate-limit';

vi.mock('@/lib/db/prisma', () => ({
  prisma: { auditLog: { create: vi.fn() } },
}));

import { prisma } from '@/lib/db/prisma';

const auditCreate = vi.mocked(prisma.auditLog.create);

const ROUTE_CTX = { params: Promise.resolve({} as Record<string, string>) };

function makeRequest(url: string, init: { method: string; headers?: Record<string, string>; body?: string }): NextRequest {
  return new NextRequest(url, init);
}

describe('withApiHandler (spec §8.1, §8.5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auditCreate.mockResolvedValue({} as never);
    resetRateLimitStoreForTests();
    vi.unstubAllEnvs();
  });

  it('desteklenmeyen metot → 405 + Allow header', async () => {
    const handler = withApiHandler(
      { rateLimit: 'publicRead', methods: ['GET'] },
      async () => new Response('ok'),
    );
    const response = await handler(
      makeRequest('http://localhost/api/x', { method: 'POST' }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET');
  });

  it('payload boyut sınırı aşımı → 413', async () => {
    const handler = withApiHandler(
      { rateLimit: 'progress', methods: ['POST'], maxBodyBytes: 64 },
      async () => new Response('ok'),
    );
    const big = JSON.stringify({ data: 'x'.repeat(200) });
    const response = await handler(
      makeRequest('http://localhost/api/x', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': String(big.length) },
        body: big,
      }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(413);
  });

  it('geçersiz JSON body → güvenli 400 (parse hatası sızdırılmaz)', async () => {
    const handler = withApiHandler(
      { rateLimit: 'progress', methods: ['POST'] },
      async () => new Response('ok'),
    );
    const response = await handler(
      makeRequest('http://localhost/api/x', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: 'not-json{{',
      }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('BAD_REQUEST');
  });

  it('limit aşımı → 429 + Retry-After + generic mesaj', async () => {
    vi.stubEnv('RATE_LIMIT_SEARCH_PER_MIN', '2');
    const handler = withApiHandler(
      { rateLimit: 'search', methods: ['GET'] },
      async () => new Response('ok'),
    );
    const request = () =>
      makeRequest('http://localhost/api/x?q=a', { method: 'GET' });

    expect((await handler(request(), ROUTE_CTX)).status).toBe(200);
    expect((await handler(request(), ROUTE_CTX)).status).toBe(200);
    const blocked = await handler(request(), ROUTE_CTX);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    const body = (await blocked.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe('RATE_LIMITED');
    expect(body.error.message).not.toContain('Error');
  });

  it('handler ApiError fırlatırsa → güvenli hata zarfı', async () => {
    const handler = withApiHandler(
      { rateLimit: 'publicRead', methods: ['GET'] },
      async () => {
        throw new ApiError('NOT_FOUND', 'Bulunamadı.');
      },
    );
    const response = await handler(
      makeRequest('http://localhost/api/x', { method: 'GET' }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(404);
  });

  it('handler bilinmeyen hata fırlatırsa → 500, stack SIZMAZ (§21.3)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const handler = withApiHandler(
      { rateLimit: 'publicRead', methods: ['GET'] },
      async () => {
        throw new Error('internal: db password hunter2');
      },
    );
    const response = await handler(
      makeRequest('http://localhost/api/x', { method: 'GET' }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).not.toContain('hunter2');
    expect(text).not.toContain('stack');
    spy.mockRestore();
  });

  it('adminLogin bloğu RATE_LIMIT_BLOCK audit yazar (§17.1)', async () => {
    vi.stubEnv('RATE_LIMIT_ADMIN_LOGIN_PER_15MIN', '1');
    const handler = withApiHandler(
      { rateLimit: 'adminLogin', methods: ['POST'] },
      async () => new Response('ok'),
    );
    const request = () =>
      makeRequest('http://localhost/api/x', {
        method: 'POST',
        body: '{}',
        headers: { 'content-type': 'application/json' },
      });

    await handler(request(), ROUTE_CTX);
    const blocked = await handler(request(), ROUTE_CTX);
    expect(blocked.status).toBe(429);
    expect(auditCreate).toHaveBeenCalledTimes(1);
    const entry = auditCreate.mock.calls[0]![0].data as { action: string; result: string };
    expect(entry.action).toBe('rate_limit_block');
    expect(entry.result).toBe('failure');
  });

  it('CORS: izinli origin header alır, izinsiz origin almaz (§8.5)', async () => {
    vi.stubEnv('API_ALLOWED_ORIGINS', 'https://iznik.example,https://app.iznik.example');
    const handler = withApiHandler(
      { rateLimit: 'publicRead', methods: ['GET'] },
      async () => new Response('ok'),
    );

    const allowed = await handler(
      makeRequest('http://localhost/api/x', {
        method: 'GET',
        headers: { origin: 'https://iznik.example' },
      }),
      ROUTE_CTX,
    );
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://iznik.example');

    const denied = await handler(
      makeRequest('http://localhost/api/x', {
        method: 'GET',
        headers: { origin: 'https://evil.example' },
      }),
      ROUTE_CTX,
    );
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('CORS: wildcard origin asla izinli değildir', async () => {
    vi.stubEnv('API_ALLOWED_ORIGINS', '*');
    const handler = withApiHandler(
      { rateLimit: 'publicRead', methods: ['GET'] },
      async () => new Response('ok'),
    );
    const response = await handler(
      makeRequest('http://localhost/api/x', {
        method: 'GET',
        headers: { origin: 'https://anything.example' },
      }),
      ROUTE_CTX,
    );
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('OPTIONS preflight → 204', async () => {
    const handler = withApiHandler(
      { rateLimit: 'publicRead', methods: ['GET'] },
      async () => new Response('ok'),
    );
    const response = await handler(
      makeRequest('http://localhost/api/x', { method: 'OPTIONS' }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(204);
  });

  it('L-4: preflight Allow-Methods handler’ın metot listesinden üretilir', async () => {
    const handler = withApiHandler(
      { rateLimit: 'publicRead', methods: ['GET', 'PATCH'] },
      async () => new Response('ok'),
    );
    const response = await handler(
      makeRequest('http://localhost/api/x', {
        method: 'OPTIONS',
        headers: { 'access-control-request-method': 'PATCH' },
      }),
      ROUTE_CTX,
    );
    expect(response.headers.get('access-control-allow-methods')).toBe(
      'GET, PATCH, OPTIONS',
    );
  });

  it('L-3: dolu JSON body + yanlış Content-Type → 415', async () => {
    const handler = withApiHandler(
      { rateLimit: 'progress', methods: ['POST'] },
      async () => new Response('ok'),
    );
    const response = await handler(
      makeRequest('http://localhost/api/x', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: '{"email":"a@b.c"}',
      }),
      ROUTE_CTX,
    );
    expect(response.status).toBe(415);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('L-3: Content-Type eksik dolu body → 415; charset sonekli JSON kabul edilir; BOŞ body güvenli işlenir', async () => {
    const handler = withApiHandler(
      { rateLimit: 'progress', methods: ['POST'] },
      async ({ body }) => new Response(JSON.stringify(body ?? null)),
    );

    // Content-Type yok + dolu body → 415
    const noType = await handler(
      makeRequest('http://localhost/api/x', { method: 'POST', body: '{"a":1}' }),
      ROUTE_CTX,
    );
    expect(noType.status).toBe(415);

    // application/json; charset=utf-8 → kabul
    const withCharset = await handler(
      makeRequest('http://localhost/api/x', {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: '{"a":1}',
      }),
      ROUTE_CTX,
    );
    expect(withCharset.status).toBe(200);

    // Boş body POST → {} olarak güvenli işlenir (handler'a null nesne gitmez)
    const empty = await handler(
      makeRequest('http://localhost/api/x', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '',
      }),
      ROUTE_CTX,
    );
    expect(empty.status).toBe(200);
    expect(await empty.text()).toBe('{}');
  });

  it("route params await edilerek handler'a geçer", async () => {
    const handler = withApiHandler<{ id: string }>(
      { rateLimit: 'publicRead', methods: ['GET'] },
      async ({ params }) => new Response(params.id),
    );
    const response = await handler(
      makeRequest('http://localhost/api/x', { method: 'GET' }),
      { params: Promise.resolve({ id: 'iznik' }) },
    );
    expect(await response.text()).toBe('iznik');
  });
});
