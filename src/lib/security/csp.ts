import type { NextResponse } from 'next/server';

/**
 * İznik 3D Rehber — CSP ve security-header inşası (spec §9.3, §9.4)
 *
 * Sahiplik: middleware / security headers (güvenlik incelemesi F-2
 * düzeltmesi). Bu modül `src/middleware.ts`'in TEST EDİLEBİLİR parçasıdır:
 * header/CSP inşası burada, TEK uygulama noktası (enforcement) middleware'de
 * kalır — bu modül istek işlemez, yalnızca değer üretir.
 *
 * F-2: CSP inşası (nonce tabanlı script-src, CDN origin fail-closed,
 * prod-only direktifler) middleware'den buraya taşındı. Davranış DEĞİŞMEDİ;
 * yalnızca test edilebilirlik için yeniden yerleşim yapıldı
 * (src/lib/security/__tests__/csp.test.ts).
 */

/**
 * NODE_ENV Next.js çalışma zamanında sabittir; çağrı anında okunur
 * (test edilebilirlik — modül-yükleme anında okumakla runtime eşdeğeri).
 */
function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

/**
 * Rota-bazlı header profili (varsayılan: en strict — hiçbir istisna YOK).
 *
 * İstisnalar YALNIZCA middleware'de sabit path eşleşmesiyle açılır; istek
 * girdisinden türetilemez. Her istisna aşağıda gerekçelidir:
 *
 *  - allowSameOriginFraming (/3d-viewer): spec §10.5'in ZORUNLU kıldığı
 *    sandboxed-iframe görüntüleyici mimarisinin çalışması için viewer
 *    sayfasının SAME-ORIGIN iframe içinde açılabilmesi gerekir. Global
 *    `frame-ancestors 'none'` + X-Frame-Options DENY bu sayfayı same-origin
 *    iframe'de bile engelliyordu (model viewer'ın hiç yüklenememesinin kök
 *    nedeni). frame-ancestors 'self' dış framing'i (clickjacking) tamamen
 *    engellemeye devam eder; yalnızca kendi sayfalarımız gömebilir.
 *
 *  - publicMediaCrossOrigin (/media/public/*): sandbox iframe
 *    (allow-same-origin YOK → opaque origin) içindeki model-viewer, GLB ve
 *    posterleri fetch/no-cors ile çeker. Opaque origin cross-origin
 *    sayıldığından `Cross-Origin-Resource-Policy: same-origin` bu yüklemeyi
 *    engeller. Public medya zaten HERKESE açık, salt-okunur, credential'sız
 *    içeriktir (üretimde CDN'den de cross-origin servis edilir — bu profil
 *    dev davranışını CDN sözleşmesiyle hizalar). CORP cross-origin +
 *    `Access-Control-Allow-Origin: *` (credential'sız; wildcard+credentials
 *    YASAĞI ihlal EDİLMEZ — ACAC asla yazılmaz).
 */
export interface SecurityHeaderProfile {
  readonly allowSameOriginFraming?: boolean;
  readonly publicMediaCrossOrigin?: boolean;
  /** Viewer'ın redirect kontrollü fetch sonucu oluşturduğu blob URL'si. */
  readonly allowViewerBlob?: boolean;
}

/**
 * CSP img/media/connect kaynaklarına CDN origin'ini ekler (spec §9.4).
 * Yalnızca https origin kabul edilir; tanımsızsa eklenmez (fail-closed).
 */
function cdnOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_CDN_BASE_URL;
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * CSP — NONCE TABANLI (güvenlik incelemesi M-3; spec §9.4, Next.js resmi
 * nonce deseni): istek başına nonce üretilir, `script-src 'nonce-...'
 * 'strict-dynamic'` ile yalnızca nonce taşıyan scriptler çalışır.
 *
 * Next.js, middleware'den gelen `x-nonce` request header'ını tanır ve RSC
 * bootstrap/inline scriptlerine nonce'u OTOMATİK ekler; nonce kullanan
 * sayfalar dinamik render edilir (nonce cache'lenemez).
 *
 * ORTAM FARKI (yalnızca script-src): `next dev` webpack chunk'larını `eval`
 * ile sarar ve react-refresh inline script'leri nonce'suz enjekte eder;
 * prod CSP bunları engeller → dev'de hydration çöker. Bu nedenle DEV'de
 * `script-src 'self' 'unsafe-inline' 'unsafe-eval'` kullanılır (Next.js
 * HMR/react-refresh/webpack-eval için standart gereksinim). Bu DAL
 * DEV-ONLY'dir: PROD nonce+strict-dynamic ile strict kalır (spec §9.4);
 * HMR/eval dev araçlarıdır, üretim yüzeyine asla sızmaz. Diğer tüm
 * direktifler iki modda da değişmez.
 */
export function buildContentSecurityPolicy(
  nonce: string,
  profile: SecurityHeaderProfile = {},
): string {
  const cdn = cdnOrigin();

  const viewerBlob = profile.allowViewerBlob === true ? ['blob:'] : [];
  // img-src'de blob: 3D poster SHA-256 doğrulama önizlemesi (Model3DViewer) ve
  // admin ikon önizlemesi (CategoriesManager) için gereklidir; connect/media
  // blob'u yalnızca sandbox viewer profilinde açılır.
  const imgSrc = ["'self'", 'data:', 'blob:', ...(cdn ? [cdn] : [])];
  const mediaSrc = ["'self'", ...viewerBlob, ...(cdn ? [cdn] : [])];
  // connect-src: yalnızca API (self), harita servisi (spec §9.4/§11.1) ve
  // CDN origin (Faz 6: 3D GLB fetch — model-viewer — ve offline paket
  // indirme fetch() kullanır; spec §10.5/§14.3). CDN env'siz eklenmez
  // (fail-closed).
  // GEREKLİLİK NOTU (mapbox provider çalışabilirliği): mapbox-gl v3 dist'i
  // (kanıt: dist/mapbox-gl.js) session/lisans doğrulamasını
  // `https://events.mapbox.com/events/v2` path'inden yapar; bu host CSP'de
  // eksikse map 'error' event'i ile düşer (MapView fallback). Yalnızca gerekli
  // TAM HOST eklenmiştir — `https://*.mapbox.com` WILDCARD'I YOKTUR.
  const connectSrc = [
    "'self'",
    'https://api.mapbox.com',
    'https://events.mapbox.com',
    ...viewerBlob,
    ...(cdn ? [cdn] : []),
  ];

  // script-src: prod'da nonce + strict-dynamic (nonce'lu scriptler child
  // script yükleyebilir; CSP3 tarayıcılarında 'self' bypass edilemez —
  // nonce'suz inline YOK). Dev'de HMR/eval gereksinimi (yukarıdaki yorum).
  const scriptSrc = isProduction()
    ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";

  const directives = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    // /3d-viewer istisnası dışında framing TAMAMEN kapalı ('none').
    profile.allowSameOriginFraming === true
      ? "frame-ancestors 'self'"
      : "frame-ancestors 'none'",
    "form-action 'self'",
    `connect-src ${connectSrc.join(' ')}`,
    `img-src ${imgSrc.join(' ')}`,
    `media-src ${mediaSrc.join(' ')}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    // Production'da aktif (spec §9.4)
    ...(isProduction() ? ['upgrade-insecure-requests'] : []),
  ];

  return directives.join('; ');
}

/**
 * Tüm sayfa yanıtlarına spec §9.3–9.4 header setini uygular.
 * Middleware tek uygulama noktasıdır; statik varlıklar (_next/static,
 * _next/image, favicon) için header'lar altyapı/CDN katmanında uygulanır
 * (infra-deployment sahipliği).
 */
export function applySecurityHeaders(
  response: NextResponse,
  nonce: string,
  profile: SecurityHeaderProfile = {},
): NextResponse {
  const headers = response.headers;

  headers.set('Content-Security-Policy', buildContentSecurityPolicy(nonce, profile));
  headers.set('X-Content-Type-Options', 'nosniff');
  // /3d-viewer istisnası: same-origin framing'e izin (frame-ancestors 'self'
  // ile eşdeğer kapsam; XFO eski tarayıcılar için korunur).
  headers.set(
    'X-Frame-Options',
    profile.allowSameOriginFraming === true ? 'SAMEORIGIN' : 'DENY',
  );
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Gereksiz browser feature'larını kapat (spec §9.3); geolocation yalnızca
  // kendi sayfalarımızda, foreground kullanım için açık (spec §15.4).
  headers.set(
    'Permissions-Policy',
    'camera=(), microphone=(), payment=(), usb=(), accelerometer=(), gyroscope=(), magnetometer=(), geolocation=(self)',
  );
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  if (profile.publicMediaCrossOrigin === true) {
    // Public, salt-okunur, credential'sız medya: opaque-origin sandbox iframe
    // fetch'i için cross-origin kaynak paylaşımı (üretimde CDN eşdeğeri).
    headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
    headers.set('Access-Control-Allow-Origin', '*');
  } else {
    headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  }

  // HSTS yalnızca production'da (spec §9.3; development HTTP üzerinde kilitlenmez)
  if (isProduction()) {
    headers.set(
      'Strict-Transport-Security',
      'max-age=63072000; includeSubDomains; preload',
    );
  }

  return response;
}
