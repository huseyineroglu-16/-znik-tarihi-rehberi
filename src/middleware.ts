import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { trustedSiteOrigin } from '@/lib/seo/site-url';
import { applySecurityHeaders } from '@/lib/security/csp';

/**
 * İznik 3D Rehber — Edge middleware (spec §9.1, §9.3, §9.4)
 *
 * GÖREV 1 — Security headers: tüm sayfa yanıtlarına spec §9.3–9.4 header
 * seti. CSP/header İNŞASI test edilebilir modüldedir (güvenlik incelemesi
 * F-2): src/lib/security/csp.ts — bu dosya TEK uygulama noktasıdır.
 * GÖREV 2 — /admin ilk katman gate'i (spec §9.1):
 *   ⚠ Middleware YALNIZCA ilk katmandır. Asıl yetki kontrolü (auth + MFA +
 *   RBAC + cityAccess + CSRF) server route/handler ve server action
 *   seviyesinde kanonik src/lib/auth/* primitifleriyle yapılır (auth-rbac
 *   sahipliği, AGENTS.md §4). Bu gate tek başına yetkilendirme DEĞİLDİR ve
 *   default-deny çalışır: session cookie yoksa/bozuksa istek login'e
 *   yönlendirilir.
 *
 * Statik varlıklar (_next/static, _next/image, favicon) için header'lar
 * altyapı/CDN katmanında uygulanır (infra-deployment sahipliği).
 */

/** Admin session cookie adı — kanonik: src/lib/auth/session.ts. */
const ADMIN_SESSION_COOKIE = 'iznik_admin_session';

/** Auth gerektirmeyen tek admin alt yolu: login sayfası (spec §9.2). */
const ADMIN_LOGIN_PATH = '/admin/login';

/**
 * Rota-bazlı header profili istisnaları (gerekçeler: src/lib/security/csp.ts
 * SecurityHeaderProfile). SABİT path eşleşmesi — istek girdisinden türetilmez.
 *
 *  - /3d-viewer: spec §10.5 sandboxed-iframe görüntüleyici sayfası; same-
 *    origin framing gerekli (frame-ancestors 'self' + XFO SAMEORIGIN).
 *  - /media/public/*: public medya; sandbox iframe (opaque origin) içindeki
 *    model-viewer'ın GLB/poster fetch'i için CORP cross-origin + ACAO '*'
 *    (credential'sız public içerik; üretim CDN davranışının dev eşdeğeri).
 */
const VIEWER_EMBED_PATH = '/3d-viewer';
const PUBLIC_MEDIA_PATH_PREFIX = '/media/public/';

/** 256-bit base64url token biçimi (43 karakter) — hızlı format kontrolü. */
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function middleware(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;

  // ---- İstek başına nonce (M-3): Next.js x-nonce header'ını tanır ve
  // scriptlerine otomatik ekler. requestHeaders'i değiştirmek yanıtı
  // dinamik render'a zorlar (nonce cache'lenemez — istenen davranış).
  const nonce = btoa(crypto.randomUUID());
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);

  // ---- /admin ilk katman gate'i (spec §9.1) — default deny ----
  // Login sayfası (auth gerektirmeyen tek admin alt yolu) muaftır.
  // Cookie yoksa veya token biçimi geçersizse reddet. Cookie VARSA bile bu
  // bir yetkilendirme DEĞİLDİR: gerçek doğrulama (session DB kontrolü, MFA,
  // RBAC, cityAccess, CSRF) kanonik src/lib/auth/* ile handler/server action
  // seviyesinde yapılır (spec §9.1). Edge'de DB erişimi olmadığından burada
  // yalnızca varlık + format kontrolü yapılabilir.
  const isAdminPath =
    pathname === '/admin' || pathname.startsWith('/admin/');
  if (isAdminPath && pathname !== ADMIN_LOGIN_PATH) {
    const sessionCookie = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
    if (!sessionCookie || !SESSION_TOKEN_PATTERN.test(sessionCookie)) {
      const loginUrl = new URL(ADMIN_LOGIN_PATH, trustedSiteOrigin(request.url));
      return applySecurityHeaders(
        NextResponse.redirect(loginUrl),
        nonce,
      );
    }
  }

  // ---- Request-header dokunuşu YALNIZCA sayfa (HTML) isteklerinde ----
  // x-nonce request header'ı yalnızca Next.js'in HTML/RSC render'ında
  // scriptlere nonce eklemesi için gereklidir; API route'ları nonce
  // kullanmaz. Middleware request-header değişikliğinde Next.js istek
  // gövdesini yeniden kurar ve `middlewareClientMaxBodySize` üstündeki
  // gövdeler KISALIR — kısalan multipart gövde `request.formData()`
  // parse hatasına yol açar (admin upload 400 regresyonunun kök nedeni).
  // Bu yüzden /api/* isteklerinde request header'larına DOKUNULMAZ;
  // response güvenlik header'ları (aşağıda) her yanıtta korunur.
  const response = pathname.startsWith('/api/')
    ? NextResponse.next()
    : NextResponse.next({ request: { headers: requestHeaders } });
  return applySecurityHeaders(response, nonce, {
    allowSameOriginFraming: pathname === VIEWER_EMBED_PATH,
    allowViewerBlob: pathname === VIEWER_EMBED_PATH,
    publicMediaCrossOrigin: pathname.startsWith(PUBLIC_MEDIA_PATH_PREFIX),
  });
}

export const config = {
  // Tüm route'lar; yalnızca Next.js iç statik varlıkları hariç tut.
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
