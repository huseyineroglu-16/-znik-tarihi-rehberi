import { describe, expect, it, vi, afterEach } from 'vitest';
import { ApiError, toSafeErrorResponse } from '../safeError';

describe('safeError (spec §8.2, §21.3)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('ApiError → kendi status/code/message + details zarfı', async () => {
    const response = toSafeErrorResponse(
      new ApiError('NOT_FOUND', 'Şehir bulunamadı.'),
    );
    expect(response.status).toBe(404);
    const body = (await response.json()) as {
      error: { code: string; message: string };
    };
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.message).toBe('Şehir bulunamadı.');
  });

  it('bilinmeyen hata → 500 INTERNAL_ERROR + generic mesaj (stack SIZMAZ)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = toSafeErrorResponse(
      new Error('Prisma connection failed at postgres://user:SECRET@db:5432'),
    );
    expect(response.status).toBe(500);
    const text = await response.text();
    const body = JSON.parse(text) as { error: { code: string; message: string } };
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(body.error.message).toBe('Beklenmeyen bir hata oluştu.');
    // §21.3: error response stack trace / internal detay İÇERMEZ.
    expect(text).not.toContain('SECRET');
    expect(text).not.toContain('Prisma');
    expect(text).not.toContain('at ');
    // İç detay yalnızca sunucu log'una gitti.
    expect(spy).toHaveBeenCalled();
  });

  it('details yalnızca güvenli alan-hata listesi taşır', async () => {
    const response = toSafeErrorResponse(
      new ApiError('VALIDATION_ERROR', 'Geçersiz istek parametreleri.', {
        details: { fields: [{ field: 'pageSize', reason: 'pozitif tam sayı olmalı' }] },
      }),
    );
    const body = (await response.json()) as {
      error: { details: { fields: unknown[] } };
    };
    expect(body.error.details.fields).toHaveLength(1);
  });

  it('ApiError bilinmeyen status ile throw edilamaz (tip güvenliği)', () => {
    const err = new ApiError('RATE_LIMITED', 'Çok fazla istek.');
    expect(err.status).toBe(429);
    expect(err.code).toBe('RATE_LIMITED');
  });
});
