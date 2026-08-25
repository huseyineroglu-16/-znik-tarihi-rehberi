import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/prisma', () => ({
  prisma: { auditLog: { create: vi.fn() } },
}));

import { prisma } from '@/lib/db/prisma';
import { extractAuditRequestContext } from '../request-context';

const createMock = vi.mocked(prisma.auditLog.create);

describe('extractAuditRequestContext — trust proxy', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function makeRequest(headers: Record<string, string>): Request {
    return new Request('https://example.com/api/admin/places', {
      headers,
    });
  }

  it('trust-proxy KAPALIyken X-Forwarded-For yok sayılır (IP sızıntısı yok)', () => {
    vi.stubEnv('RATE_LIMIT_TRUST_PROXY', '');
    const ctx = extractAuditRequestContext(
      makeRequest({ 'x-forwarded-for': '203.0.113.9' }),
    );
    expect(ctx.ipAddress).toBeNull();
  });

  it('trust-proxy "false" iken de IP null döner', () => {
    vi.stubEnv('RATE_LIMIT_TRUST_PROXY', 'false');
    const ctx = extractAuditRequestContext(
      makeRequest({ 'x-forwarded-for': '203.0.113.9' }),
    );
    expect(ctx.ipAddress).toBeNull();
  });

  it('trust-proxy AÇIKken XFF’un SAĞDAN (rightmost) IP’si döner — sol eleman spoof edilemez (M-2)', () => {
    vi.stubEnv('RATE_LIMIT_TRUST_PROXY', 'true');
    const ctx = extractAuditRequestContext(
      makeRequest({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }),
    );
    expect(ctx.ipAddress).toBe('10.0.0.1');
  });

  it('tek elemanlı XFF aynen döner', () => {
    vi.stubEnv('RATE_LIMIT_TRUST_PROXY', 'true');
    const ctx = extractAuditRequestContext(
      makeRequest({ 'x-forwarded-for': '203.0.113.9' }),
    );
    expect(ctx.ipAddress).toBe('203.0.113.9');
  });

  it('trust-proxy açıkken geçersiz XFF değeri yok sayılır', () => {
    vi.stubEnv('RATE_LIMIT_TRUST_PROXY', 'true');
    const ctx = extractAuditRequestContext(
      makeRequest({
        'x-forwarded-for': 'javascript:alert(1) <script>',
      }),
    );
    expect(ctx.ipAddress).toBeNull();
  });

  it('güvenli x-request-id headerı olduğu gibi kullanılır', () => {
    vi.stubEnv('RATE_LIMIT_TRUST_PROXY', 'true');
    const ctx = extractAuditRequestContext(
      makeRequest({ 'x-request-id': 'req-123_abc' }),
    );
    expect(ctx.requestId).toBe('req-123_abc');
  });

  it('enjeksiyon içeren x-request-id reddedilir ve UUID üretilir', () => {
    const ctx = extractAuditRequestContext(
      makeRequest({ 'x-request-id': 'bad id<script>alert(1)</script>' }),
    );
    expect(ctx.requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  it('userAgent kırpılır; yoksa null', () => {
    vi.stubEnv('RATE_LIMIT_TRUST_PROXY', 'true');
    const longUa = 'M'.repeat(500);
    const ctx = extractAuditRequestContext(makeRequest({ 'user-agent': longUa }));
    expect(ctx.userAgent!.length).toBe(256);
    expect(extractAuditRequestContext(makeRequest({})).userAgent).toBeNull();
  });
});
