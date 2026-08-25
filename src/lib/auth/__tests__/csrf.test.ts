import { describe, expect, it } from 'vitest';
import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  buildCsrfCookie,
  isCsrfTokenWellFormed,
  issueCsrfToken,
  validateCsrfRequest,
  type CsrfRequestLike,
} from '../csrf';

function makeRequest(
  method: string,
  cookieValue?: string,
  headerValue?: string,
): CsrfRequestLike {
  return {
    method,
    headers: {
      get(name: string) {
        if (name.toLowerCase() === CSRF_HEADER_NAME && headerValue) {
          return headerValue;
        }
        return null;
      },
    },
    cookies: cookieValue
      ? { get: (name: string) => (name === CSRF_COOKIE_NAME ? { value: cookieValue } : undefined) }
      : undefined,
  };
}

describe('csrf (double-submit + HMAC, spec §6.4)', () => {
  it('GET/HEAD/OPTIONS muaf', () => {
    expect(validateCsrfRequest(makeRequest('GET'))).toEqual({ ok: true });
    expect(validateCsrfRequest(makeRequest('HEAD'))).toEqual({ ok: true });
    expect(validateCsrfRequest(makeRequest('OPTIONS'))).toEqual({ ok: true });
  });

  it('token\'sız POST reddedilir', () => {
    expect(validateCsrfRequest(makeRequest('POST'))).toEqual({
      ok: false,
      reason: 'MISSING_COOKIE',
    });
  });

  it('cookie var, header yok → reddedilir', () => {
    const token = issueCsrfToken();
    expect(validateCsrfRequest(makeRequest('POST', token))).toEqual({
      ok: false,
      reason: 'MISSING_HEADER',
    });
  });

  it('header ≠ cookie → reddedilir', () => {
    const cookieToken = issueCsrfToken();
    const headerToken = issueCsrfToken();
    expect(
      validateCsrfRequest(makeRequest('POST', cookieToken, headerToken)),
    ).toEqual({ ok: false, reason: 'MISMATCH' });
  });

  it('cookie = header + geçerli HMAC → kabul', () => {
    const token = issueCsrfToken();
    expect(validateCsrfRequest(makeRequest('POST', token, token))).toEqual({
      ok: true,
    });
    expect(validateCsrfRequest(makeRequest('DELETE', token, token))).toEqual({
      ok: true,
    });
  });

  it('imzasız/sahte imzalı token reddedilir (alt-domain cookie enjeksiyonu)', () => {
    // Saldırgan kendi rastgele token'ını cookie+header'a koyar — HMAC bilinmediği
    // için imza üretemez.
    const forged = 'attacker-controlled-token.ZmFrZVNpZ25hdHVyZQ';
    expect(
      validateCsrfRequest(makeRequest('POST', forged, forged)),
    ).toEqual({ ok: false, reason: 'INVALID_SIGNATURE' });
    expect(isCsrfTokenWellFormed(forged)).toBe(false);
    expect(isCsrfTokenWellFormed(issueCsrfToken())).toBe(true);
  });

  it('cookie attribute: SameSite=Lax, JS okunabilir (double-submit gereksinimi)', () => {
    const cookie = buildCsrfCookie(issueCsrfToken());
    expect(cookie.name).toBe('iznik_admin_csrf');
    expect(cookie.httpOnly).toBe(false);
    expect(cookie.sameSite).toBe('lax');
  });
});
