import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adminApiFetch,
  adminApiUpload,
  getCsrfToken,
  type AdminApiResult,
} from '../api-client';

/**
 * Admin API istemci testleri (spec §6.4, §8.2, §9.2; görev kabul kriteri 3).
 *
 *  - Mutasyon CSRF cookie'si yoksa HİÇ GÖNDERİLMEZ (double-submit §6.4)
 *  - Mutasyonda x-csrf-token header'ı cookie değeriyle AYNEN yazılır
 *  - 401 → /admin/login yönlendirmesi + UNAUTHENTICATED hatası
 *  - Hata zarfı { error: { code, message } } güvenle ayrıştırılır;
 *    zarf yoksa/bozuksa GENERIC mesaj — iç detay SIZDIRILMAZ
 *  - Upload isteğinde Content-Type ELLE VERİLMEZ (multipart boundary)
 */

const fetchMock = vi.fn();
let locationAssign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock.mockReset();
  locationAssign = vi.fn();
  // api-client document.cookie (CSRF double-submit) ve window.location
  // (401 yönlendirmesi) okur — node test ortamında stub'lanır.
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('window', { location: { assign: locationAssign } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubCsrfCookie(value: string | null): void {
  vi.stubGlobal(
    'document',
    value === null ? { cookie: 'other=1' } : { cookie: `other=1; iznik_admin_csrf=${value}` },
  );
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function errorOf<T>(result: AdminApiResult<T>) {
  expect(result.ok).toBe(false);
  if (!result.ok) return result.error;
  throw new Error('beklenen hata sonucu gelmedi');
}

describe('getCsrfToken — double-submit cookie okuma', () => {
  it('cookie varsa değeri döner', () => {
    stubCsrfCookie('abc123');
    expect(getCsrfToken()).toBe('abc123');
  });

  it('cookie yoksa null döner', () => {
    stubCsrfCookie(null);
    expect(getCsrfToken()).toBeNull();
  });
});

describe('adminApiFetch — CSRF davranışı (§6.4)', () => {
  it('mutasyon: CSRF cookie YOKSA istek HİÇ gönderilmez (fail-closed)', async () => {
    stubCsrfCookie(null);
    const result = await adminApiFetch('/api/admin/sites', { method: 'POST', body: {} });
    const err = errorOf(result);
    expect(err.code).toBe('CSRF_UNAVAILABLE');
    expect(err.status).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('mutasyon: cookie değerinden AYNEN x-csrf-token header\'ı yazılır', async () => {
    stubCsrfCookie('token-xyz');
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    const result = await adminApiFetch('/api/admin/sites', { method: 'POST', body: { a: 1 } });
    expect(result.ok).toBe(true);
    const [, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(options.method).toBe('POST');
    expect((options.headers as Record<string, string>)['x-csrf-token']).toBe('token-xyz');
    expect(options.credentials).toBe('same-origin');
    expect((options.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('GET: CSRF header ZORUNLU DEĞİLDİR (cookie yokken de çalışır)', async () => {
    stubCsrfCookie(null);
    fetchMock.mockResolvedValueOnce(jsonResponse(200, []));
    const result = await adminApiFetch('/api/admin/sites');
    expect(result.ok).toBe(true);
    const [, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(options.method).toBe('GET');
    expect((options.headers as Record<string, string>)['x-csrf-token']).toBeUndefined();
  });

  it('DELETE de mutasyon sayılır — CSRF olmadan gönderilmez', async () => {
    stubCsrfCookie(null);
    const result = await adminApiFetch('/api/admin/sites/1', { method: 'DELETE' });
    expect(errorOf(result).code).toBe('CSRF_UNAVAILABLE');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('adminApiFetch — 401 oturum davranışı (§9.2)', () => {
  it('401 → /admin/login\'e yönlendirir ve UNAUTHENTICATED döner', async () => {
    stubCsrfCookie(null);
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { error: { code: 'UNAUTHENTICATED' } }));
    const result = await adminApiFetch('/api/admin/sites');
    const err = errorOf(result);
    expect(err.status).toBe(401);
    expect(err.code).toBe('UNAUTHENTICATED');
    expect(locationAssign).toHaveBeenCalledWith('/admin/login');
  });
});

describe('adminApiFetch — güvenli hata ayrıştırma (§8.2)', () => {
  it('hata zarfı { error: { code, message } } okunur', async () => {
    stubCsrfCookie(null);
    fetchMock.mockResolvedValueOnce(
      jsonResponse(403, { error: { code: 'FORBIDDEN', message: 'Bu işlem için yetkiniz yok.' } }),
    );
    const err = errorOf(await adminApiFetch('/api/admin/users'));
    expect(err.status).toBe(403);
    expect(err.code).toBe('FORBIDDEN');
    expect(err.message).toBe('Bu işlem için yetkiniz yok.');
  });

  it('zarf YOKSA durum koduna göre GENERIC mesaj (iç detay sızdırılmaz)', async () => {
    stubCsrfCookie(null);
    fetchMock.mockResolvedValueOnce(jsonResponse(404, { unexpected: true }));
    const err = errorOf(await adminApiFetch('/api/admin/sites/999'));
    expect(err.code).toBe('ERROR');
    expect(err.message).toBe('Kayıt bulunamadı.');
  });

  it('gövde JSON DEĞİLSE generic mesaj kalır', async () => {
    stubCsrfCookie(null);
    fetchMock.mockResolvedValueOnce(new Response('<html>hata</html>', { status: 500 }));
    const err = errorOf(await adminApiFetch('/api/admin/sites'));
    expect(err.status).toBe(500);
    expect(err.message).toBe('İşlem tamamlanamadı. Lütfen tekrar deneyin.');
  });

  it('ağ hatası → NETWORK_ERROR (stack/istisna SIZDIRILMAZ)', async () => {
    stubCsrfCookie(null);
    fetchMock.mockRejectedValueOnce(new TypeError('connect ECONNREFUSED internal-detail'));
    const err = errorOf(await adminApiFetch('/api/admin/sites'));
    expect(err.status).toBe(0);
    expect(err.code).toBe('NETWORK_ERROR');
    expect(err.message).not.toContain('ECONNREFUSED');
  });

  it('details.fields zarftaki güvenli alan detayı istemciye yüzeye çıkarılır', async () => {
    stubCsrfCookie('csrf-t');
    fetchMock.mockResolvedValueOnce(
      jsonResponse(400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Geçersiz istek gövdesi.',
          details: {
            fields: [
              { field: 'poster', reason: 'dosya zorunludur' },
              { field: 'lat', reason: '-90..90 aralığında sayı bekleniyor' },
            ],
          },
        },
      }),
    );
    const err = errorOf(await adminApiUpload('/api/admin/map-models', new FormData()));
    expect(err.fields).toEqual([
      { field: 'poster', reason: 'dosya zorunludur' },
      { field: 'lat', reason: '-90..90 aralığında sayı bekleniyor' },
    ]);
  });

  it('details.fields bozuksa atlanır — savunmacı biçim kontrolü', async () => {
    stubCsrfCookie('csrf-t');
    fetchMock.mockResolvedValueOnce(
      jsonResponse(400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Geçersiz istek gövdesi.',
          details: { fields: [{ field: 42, reason: null }, 'string-entry', null] },
        },
      }),
    );
    const err = errorOf(await adminApiFetch('/api/admin/sites', { method: 'POST', body: {} }));
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.fields).toBeUndefined();
  });

  it('details.fields 5 alan ile sınırlanır (uzunluk hijyeni)', async () => {
    stubCsrfCookie('csrf-t');
    const many = Array.from({ length: 8 }, (_, i) => ({ field: `f${i}`, reason: 'r' }));
    fetchMock.mockResolvedValueOnce(
      jsonResponse(400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Geçersiz istek gövdesi.',
          details: { fields: many },
        },
      }),
    );
    const err = errorOf(await adminApiFetch('/api/admin/sites', { method: 'POST', body: {} }));
    expect(err.fields).toHaveLength(5);
  });
});

describe('adminApiUpload — multipart güvenlik', () => {
  it('CSRF cookie YOKSA upload HİÇ gönderilmez', async () => {
    stubCsrfCookie(null);
    const err = errorOf(await adminApiUpload('/api/admin/audios', new FormData()));
    expect(err.code).toBe('CSRF_UNAVAILABLE');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Content-Type ELLE VERİLMEZ (tarayıcı multipart boundary üretir)', async () => {
    stubCsrfCookie('up-token');
    fetchMock.mockResolvedValueOnce(jsonResponse(201, { id: 'x', moderationStatus: 'PENDING' }));
    const result = await adminApiUpload('/api/admin/audios', new FormData());
    expect(result.ok).toBe(true);
    const [path, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(path).toBe('/api/admin/audios');
    expect(options.method).toBe('POST');
    const headers = options.headers as Record<string, string>;
    expect(headers['x-csrf-token']).toBe('up-token');
    expect(headers['Content-Type']).toBeUndefined();
  });

  it('upload 401 → login yönlendirmesi', async () => {
    stubCsrfCookie('up-token');
    fetchMock.mockResolvedValueOnce(jsonResponse(401, {}));
    const err = errorOf(await adminApiUpload('/api/admin/map-models', new FormData()));
    expect(err.status).toBe(401);
    expect(locationAssign).toHaveBeenCalledWith('/admin/login');
  });
});
