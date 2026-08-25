import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { applySecurityHeaders, buildContentSecurityPolicy } from '../csp';
import { middleware } from '@/middleware';

/**
 * Güvenlik incelemesi F-2 düzeltmesi: CSP üretimi ve security-header
 * davranışının testleri (spec §9.1, §9.3, §9.4, §9.6).
 *
 * İki katman test edilir:
 *  1. Birim: buildContentSecurityPolicy / applySecurityHeaders (csp.ts).
 *  2. Entegrasyon: middleware() — admin gate redirect'i, nonce üretimi ve
 *     x-nonce aktarım mekanizması yalnızca middleware üzerinden gözlemlenir.
 */

/** CSP dizesini `direktif → kaynak listesi` haritasına ayrıştırır. */
function parseDirectives(csp: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const directive of csp.split(';')) {
    const trimmed = directive.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    const name = parts[0];
    if (!name) continue;
    map.set(name, parts.slice(1));
  }
  return map;
}

function cspOf(response: NextResponse): string {
  return response.headers.get('content-security-policy') ?? '';
}

/** CSP script-src'den `'nonce-...'` değerini çıkarır. */
function nonceOf(csp: string): string {
  const token = parseDirectives(csp)
    .get('script-src')
    ?.find((value) => value.startsWith("'nonce-"));
  return token ? token.slice("'nonce-".length, -1) : '';
}

/** Admin gate testleri için istek üretici. */
function adminRequest(path: string, sessionCookie?: string): NextRequest {
  const request = new NextRequest(`https://evil.example${path}`);
  if (sessionCookie !== undefined) {
    request.cookies.set('iznik_admin_session', sessionCookie);
  }
  return request;
}

// ─────────── 1. Nonce tabanlı strict CSP (spec §9.4) ───────────

describe('buildContentSecurityPolicy — nonce tabanlı strict CSP (spec §9.4)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it("PROD: script-src nonce + 'strict-dynamic'; 'unsafe-inline'/'unsafe-eval' YOK", () => {
    vi.stubEnv('NODE_ENV', 'production');
    const csp = buildContentSecurityPolicy('test-nonce-abc123');
    const scriptSrc = parseDirectives(csp).get('script-src') ?? [];

    expect(scriptSrc).toContain("'nonce-test-nonce-abc123'");
    expect(scriptSrc).toContain("'strict-dynamic'");
    // Nonce'suz inline/eval script çalışması YASAK (zayıflatma kontrolü).
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it("DEV: script-src 'self' 'unsafe-inline' 'unsafe-eval'; nonce/'strict-dynamic' YOK", () => {
    // next dev: webpack eval chunk'ları + nonce'suz react-refresh inline
    // script'leri → dev-only dal (prod nonce+strict-dynamic ile strict kalır).
    vi.stubEnv('NODE_ENV', 'development');
    const csp = buildContentSecurityPolicy('test-nonce-abc123');
    const scriptSrc = parseDirectives(csp).get('script-src') ?? [];

    expect(scriptSrc).toEqual(["'self'", "'unsafe-inline'", "'unsafe-eval'"]);
    expect(csp).not.toContain("'nonce-");
    expect(csp).not.toContain("'strict-dynamic'");
  });

  it('TEST ortamı (vitest NODE_ENV=test) dev dalını kullanır', () => {
    vi.stubEnv('NODE_ENV', 'test');
    const scriptSrc = parseDirectives(buildContentSecurityPolicy('n')).get('script-src') ?? [];

    expect(scriptSrc).toEqual(["'self'", "'unsafe-inline'", "'unsafe-eval'"]);
  });

  it('DEV↔PROD: yalnızca script-src (ve prod-only upgrade-insecure-requests) farklıdır', () => {
    // Prod CSP zayıflatma regresyonu: dev dalı diğer hiçbir direktifi
    // değiştirmemelidir. upgrade-insecure-requests bilinçli olarak
    // prod-only'dir (spec §9.4 — bölüm 3'te ayrıca test edilir).
    vi.stubEnv('NODE_ENV', 'development');
    const dev = parseDirectives(buildContentSecurityPolicy('n'));
    vi.stubEnv('NODE_ENV', 'production');
    const prod = parseDirectives(buildContentSecurityPolicy('n'));

    expect(dev.get('script-src')).not.toEqual(prod.get('script-src'));
    for (const [name, sources] of prod) {
      if (name === 'script-src' || name === 'upgrade-insecure-requests') continue;
      expect(dev.get(name)).toEqual(sources);
    }
  });

  it("default-src 'self'; object-src 'none'; base-uri/frame-ancestors/form-action kilitli", () => {
    const directives = parseDirectives(buildContentSecurityPolicy('n'));

    expect(directives.get('default-src')).toEqual(["'self'"]);
    expect(directives.get('object-src')).toEqual(["'none'"]);
    expect(directives.get('base-uri')).toEqual(["'self'"]);
    expect(directives.get('frame-ancestors')).toEqual(["'none'"]);
    expect(directives.get('form-action')).toEqual(["'self'"]);
    expect(directives.get('style-src')).toEqual(["'self'"]);
    expect(directives.get('worker-src')).toEqual(["'self'"]);
    expect(directives.get('manifest-src')).toEqual(["'self'"]);
  });
});

// ─────────── 2. CDN origin — fail-closed (spec §9.4) ───────────

describe('CDN origin — yalnız https, fail-closed (spec §9.4)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('geçerli https CDN → img-src/connect-src/media-src içinde (origin normalize)', () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'https://cdn.iznik.example/assets');
    const directives = parseDirectives(buildContentSecurityPolicy('n'));

    expect(directives.get('img-src')).toContain('https://cdn.iznik.example');
    expect(directives.get('media-src')).toContain('https://cdn.iznik.example');
    expect(directives.get('connect-src')).toContain('https://cdn.iznik.example');
  });

  it('http:// CDN → HİÇBİR direktifte CDN origin YOK (fail-closed)', () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'http://cdn.iznik.example');
    const csp = buildContentSecurityPolicy('n');

    expect(csp).not.toContain('cdn.iznik.example');
  });

  it('geçersiz değer → CDN origin YOK', () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', 'not-a-url');
    expect(buildContentSecurityPolicy('n')).not.toContain('not-a-url');
  });

  it('tanımsız/boş → CDN origin YOK', () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', '');
    const csp = buildContentSecurityPolicy('n');

    expect(csp).not.toContain('https://cdn');
  });

  it('blob kaynakları yalnız sandbox viewer profiline eklenir', () => {
    const regular = parseDirectives(buildContentSecurityPolicy('n'));
    const viewer = parseDirectives(buildContentSecurityPolicy('n', { allowViewerBlob: true }));

    expect(regular.get('connect-src')).not.toContain('blob:');
    expect(viewer.get('connect-src')).toContain('blob:');
    expect(viewer.get('img-src')).toContain('blob:');
    expect(viewer.get('media-src')).toContain('blob:');
  });

  it("connect-src CDN'siz de 'self' + harita API'leri taşır", () => {
    vi.stubEnv('NEXT_PUBLIC_CDN_BASE_URL', '');
    const directives = parseDirectives(buildContentSecurityPolicy('n'));

    // events.mapbox.com: mapbox-gl v3 session/lisans endpoint'i (dist
    // kanıtlı); eksikse map 'error' → fallback. Tam host — wildcard YOK.
    expect(directives.get('connect-src')).toEqual([
      "'self'",
      'https://api.mapbox.com',
      'https://events.mapbox.com',
    ]);
  });

  it('events.mapbox.com hem DEV hem PROD varyantında connect-src içinde', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(
      parseDirectives(buildContentSecurityPolicy('n')).get('connect-src'),
    ).toContain('https://events.mapbox.com');

    vi.stubEnv('NODE_ENV', 'production');
    expect(
      parseDirectives(buildContentSecurityPolicy('n')).get('connect-src'),
    ).toContain('https://events.mapbox.com');
  });
});

// ─────────── 3. Prod-only direktifler (spec §9.3/§9.4) ───────────

describe('upgrade-insecure-requests + HSTS — yalnızca production (spec §9.3/§9.4)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('dev: upgrade-insecure-requests YOK, HSTS YOK', () => {
    vi.stubEnv('NODE_ENV', 'development');
    const response = applySecurityHeaders(new NextResponse(null), 'n');

    expect(cspOf(response)).not.toContain('upgrade-insecure-requests');
    expect(response.headers.get('strict-transport-security')).toBeNull();
  });

  it('prod: CSP upgrade-insecure-requests + HSTS içerir', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const response = applySecurityHeaders(new NextResponse(null), 'n');

    expect(cspOf(response)).toContain('upgrade-insecure-requests');
    expect(response.headers.get('strict-transport-security')).toBe(
      'max-age=63072000; includeSubDomains; preload',
    );
  });

  it('ortak header seti her ortamda uygulanır (spec §9.3)', () => {
    const response = applySecurityHeaders(new NextResponse(null), 'n');

    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('referrer-policy')).toBe(
      'strict-origin-when-cross-origin',
    );
    expect(response.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    // Gereksiz feature'lar kapalı; geolocation yalnız self (spec §15.4).
    const permissions = response.headers.get('permissions-policy') ?? '';
    expect(permissions).toContain('camera=()');
    expect(permissions).toContain('microphone=()');
    expect(permissions).toContain('geolocation=(self)');
  });
});

// ─────────── 4. Admin gate — ilk katman default-deny (spec §9.1) ───────────

describe('middleware /admin gate — default-deny ilk katman (spec §9.1)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('cookie yok → /admin/login redirect', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    const response = middleware(adminRequest('/admin/x'));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://iznik.example/admin/login',
    );
  });

  it('Host header spoof etkisiz: Location origin NEXT_PUBLIC_SITE_URL\'den (spec §9.6)', () => {
    // İstek URL'si saldırgan kontrollü evil.example; redirect hedefi
    // yine de trusted env origin'ine kurulur (site-url L-2/Y-1 politikası).
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    const response = middleware(adminRequest('/admin/secret'));

    const location = response.headers.get('location') ?? '';
    expect(location).toBe('https://iznik.example/admin/login');
    expect(location).not.toContain('evil.example');
  });

  it('cookie VAR ama biçim geçersiz → redirect (format kontrolü)', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    const response = middleware(adminRequest('/admin/x', 'kisa-token'));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://iznik.example/admin/login',
    );
  });

  it('geçerli biçimli cookie → gate geçilir (yetkilendirme DEĞİL)', () => {
    // 43 karakter base64url — yalnızca biçim kontrolü; gerçek doğrulama
    // handler/server action seviyesinde kanonik auth primitifleriyle.
    const token = 'A'.repeat(43);
    const response = middleware(adminRequest('/admin/x', token));

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
  });

  it("/admin/login cookie'siz → redirect YOK (tek muaf alt yol)", () => {
    const response = middleware(adminRequest('/admin/login'));

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
  });

  it('redirect yanıtı da security header seti taşır', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://iznik.example');
    // CSP nonce assertion'ı prod davranışıdır (dev dalı nonce'suz).
    vi.stubEnv('NODE_ENV', 'production');
    const response = middleware(adminRequest('/admin/x'));

    expect(cspOf(response)).toContain("'nonce-");
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });
});

// ─────────── 6. Rota-bazlı header profili (3d-viewer / public medya) ───────────

describe('rota-bazlı header profili — dar kapsamlı istisnalar (spec §10.5)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('/3d-viewer: frame-ancestors self + XFO SAMEORIGIN (same-origin sandbox iframe)', () => {
    const response = middleware(new NextRequest('https://iznik.example/3d-viewer?src=x'));
    expect(cspOf(response)).toContain("frame-ancestors 'self'");
    expect(cspOf(response)).not.toContain("frame-ancestors 'none'");
    expect(response.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    // Diğer kilitler zayıflamaz.
    expect(cspOf(response)).toContain("object-src 'none'");
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
  });

  it('NEGATİF: /3d-viewer dışı sayfalar framing\'e KAPALI kalır (clickjacking regresyonu)', () => {
    const response = middleware(new NextRequest('https://iznik.example/iznik'));
    expect(cspOf(response)).toContain("frame-ancestors 'none'");
    expect(response.headers.get('x-frame-options')).toBe('DENY');
  });

  it('/media/public/*: CORP cross-origin + ACAO * (opaque-origin GLB fetch; credentials YOK)', () => {
    const response = middleware(
      new NextRequest('https://iznik.example/media/public/2026/abc.glb'),
    );
    expect(response.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    // Wildcard + credentials YASAĞI (AGENTS.md §7) ihlal edilmez.
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('NEGATİF: /media/public dışı yanıtlarda CORP same-origin + ACAO YOK', () => {
    const response = middleware(new NextRequest('https://iznik.example/iznik'));
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('applySecurityHeaders profili doğrudan: varsayılan (profilsiz) davranış DEĞİŞMEZ', () => {
    const response = applySecurityHeaders(new NextResponse(null), 'n');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(cspOf(response)).toContain("frame-ancestors 'none'");
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
  });
});

// ─────────── 5. Nonce — istek başına rastgele + aktarım (M-3) ───────────

describe('nonce — istek başına rastgele, x-nonce aktarımı korunur (M-3)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('her istekte farklı nonce üretilir (prod)', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const first = nonceOf(cspOf(middleware(new NextRequest('https://iznik.example/'))));
    const second = nonceOf(cspOf(middleware(new NextRequest('https://iznik.example/'))));

    expect(first).not.toBe('');
    expect(second).not.toBe('');
    expect(first).not.toBe(second);
  });

  it('x-nonce request header aktarımı CSP nonce\'u ile eşleşir (prod)', () => {
    // NextResponse.next({ request: { headers } }) aktarım mekanizması:
    // x-middleware-request-* header'ları üzerinden request header'ları
    // uygulamaya iletilir — nonce'un Next.js scriptlerine eklenmesi bunu
    // gerektirir (kırılması F-2 kapsamında regresyondur).
    vi.stubEnv('NODE_ENV', 'production');
    const response = middleware(new NextRequest('https://iznik.example/'));

    const forwardedNonce = response.headers.get('x-middleware-request-x-nonce');
    expect(forwardedNonce).toBe(nonceOf(cspOf(response)));
  });

  it('public sayfa yanıtı tam header seti alır (prod)', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const response = middleware(new NextRequest('https://iznik.example/'));

    expect(cspOf(response)).toContain("'strict-dynamic'");
    expect(cspOf(response)).toContain("'nonce-");
    expect(cspOf(response)).not.toContain("'unsafe-inline'");
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('strict-transport-security')).toBe(
      'max-age=63072000; includeSubDomains; preload',
    );
  });

  it('public sayfa yanıtı dev CSP alır: unsafe-inline/unsafe-eval VAR, nonce YOK', () => {
    // Dev runtime smoke senaryosunun birim karşılığı: next dev'de webpack
    // eval + react-refresh inline script'leri çalışabilmelidir (hydration).
    vi.stubEnv('NODE_ENV', 'development');
    const response = middleware(new NextRequest('https://iznik.example/'));
    const csp = cspOf(response);

    expect(csp).toContain("'unsafe-inline'");
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).not.toContain("'nonce-");
    expect(csp).not.toContain("'strict-dynamic'");
    // Dev'de HSTS yok (spec §9.3 — development HTTP üzerinde kilitlenmez).
    expect(response.headers.get('strict-transport-security')).toBeNull();
  });

  it('/api/* isteğinde request-header DOKUNUŞU YOK (gövde kırpması önlenir), response CSP korunur', () => {
    // Admin upload 400 regresyonunun kök nedeni: middleware request-header
    // değişikliği gövdeyi yeniden kurar ve middlewareClientMaxBodySize üstü
    // SESSİZCE KISALIR → multipart formData() parse bozulur. API route'ları
    // nonce kullanmadığından request header'larına dokunulmaz; response
    // güvenlik header'ları (CSP dahil) her yanıtta KORUNUR.
    vi.stubEnv('NODE_ENV', 'production');
    const response = middleware(
      new NextRequest('https://iznik.example/api/admin/map-models', { method: 'POST' }),
    );

    // Request-header aktarımı OLMAZ (x-middleware-request-* yok).
    expect(response.headers.get('x-middleware-request-x-nonce')).toBeNull();
    // Response güvenlik header'ları korunur.
    expect(cspOf(response)).toContain("default-src 'self'");
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
  });

  it('sayfa isteğinde nonce aktarımı SÜRER (muafiyet yalnız /api)', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const publicResponse = middleware(new NextRequest('https://iznik.example/iznik'));
    expect(publicResponse.headers.get('x-middleware-request-x-nonce')).not.toBeNull();
    expect(publicResponse.headers.get('content-security-policy')).toContain("default-src 'self'");
  });
});
