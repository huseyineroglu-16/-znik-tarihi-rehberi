/*
 * İznik 3D Rehber — Service Worker (spec §9.8, §14.2)
 *
 * Sahiplik: map-3d-pwa. KAYIT yalnızca client-side ve production HTTPS
 * altında yapılır (src/lib/pwa/register-sw.ts).
 *
 * KURALLAR (spec §9.8/§14.2):
 *  - Yalnızca PUBLIC statik varlık + PUBLIC GET API yanıtları cache'lenir.
 *  - /admin*, /api/admin* ve KİMLİK TAŞIYAN (Cookie başlıklı) istekler
 *    ASLA cache'lenmez; Set-Cookie'li yanıtlar ASLA yazılmaz.
 *  - Cache listesi EXPLICIT'tir (precache + runtime kuralları aşağıda).
 *  - Cache versioning: yeni sürümde eski cache'ler activate'te silinir.
 *  - Offline fallback: navigasyon hatalarında /offline.html.
 */

const CACHE_VERSION = 'v6.0.0';
const STATIC_CACHE = 'iznik-static-' + CACHE_VERSION;
const RUNTIME_CACHE = 'iznik-runtime-' + CACHE_VERSION;
const KNOWN_CACHES = [STATIC_CACHE, RUNTIME_CACHE];

/** Explicit precache listesi (spec §14.2 "cache listesi explicit olur"). */
const PRECACHE_URLS = ['/offline.html'];

/* ─────────────────── Politika (saf fonksiyonlar — test edilir) ─────────────────── */

/**
 * Bu istek cache politikasına HİÇ girmez (yalnızca ağ):
 *  - admin sayfaları/admin API (spec §9.8),
 *  - kimlik doğrulamalı istekler (Cookie başlığı — spec §9.8/§14.2
 *    "authenticated response cache'lenmez"),
 *  - GET dışı istekler.
 */
function mustBypassCache(request) {
  if (request.method !== 'GET') return true;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return true; // yalnız same-origin
  var p = url.pathname;
  if (p === '/admin' || p.indexOf('/admin/') === 0) return true;
  if (p === '/api/admin' || p.indexOf('/api/admin/') === 0) return true;
  if (request.headers && request.headers.get('cookie')) return true;
  return false;
}

/** Yazılım varlıkları: hash'li, değişmez → cache-first. */
function isImmutableStaticAsset(pathname) {
  return pathname.indexOf('/_next/static/') === 0;
}

/** Public GET API (same-origin, kimliksiz) → network-first + offline fallback. */
function isPublicApiPath(pathname) {
  return pathname.indexOf('/api/') === 0;
}

/** Yanıt SW cache'ine yazılabilir mi? (spec §9.8 "cache integrity") */
function isCacheableResponse(response) {
  if (!response) return false;
  if (response.type !== 'basic' && response.type !== 'default') return false;
  if (response.status !== 200) return false;
  if (response.headers) {
    // Set-Cookie'li yanıt asla cache'lenmez (oturum sızıntısı önlenir).
    if (response.headers.get('set-cookie')) return false;
    // Tarayıcılar Set-Cookie/Cookie başlıklarını SW'den gizlediğinden
    // Cache-Control: no-store / private başlığı da zorunlu olarak denetlenir.
    var cacheControl = response.headers.get('cache-control');
    if (cacheControl && /\b(no-store|private)\b/i.test(cacheControl)) {
      return false;
    }
  }
  return true;
}

/* ─────────────────── Yaşam döngüsü ─────────────────── */

self.addEventListener('install', function (event) {
  event.waitUntil(
    (async function () {
      var cache = await caches.open(STATIC_CACHE);
      // Precache tek tek eklenir: bir öğe başarısız olursa install ÇÖKMEZ
      // (all() yerine catch'li put — offline.html yine de denenir).
      await Promise.all(
        PRECACHE_URLS.map(function (url) {
          return cache.add(new Request(url, { cache: 'reload' })).catch(
            function () {
              /* kurulum kısmi başarısızlıkta sürer */
            },
          );
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    (async function () {
      // Cache versioning: bilinmeyen (eski) cache'leri sil (spec §14.2).
      var names = await caches.keys();
      await Promise.all(
        names.map(function (name) {
          if (KNOWN_CACHES.indexOf(name) === -1) {
            return caches.delete(name);
          }
          return Promise.resolve();
        }),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', function (event) {
  if (event.data === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  }
});

/* ─────────────────── Fetch stratejileri ─────────────────── */

async function cacheFirst(request) {
  var cached = await caches.match(request, { ignoreVary: true });
  if (cached) return cached;
  var response = await fetch(request);
  if (isCacheableResponse(response)) {
    var cache = await caches.open(STATIC_CACHE);
    // Yanıt kopyası yazılır (body tek kez tüketilebilir).
    await cache.put(request, response.clone());
  }
  return response;
}

async function networkFirst(request, fallbackPath) {
  try {
    var response = await fetch(request);
    if (isCacheableResponse(response)) {
      var cache = await caches.open(RUNTIME_CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    var cached = await caches.match(request, { ignoreVary: true });
    if (cached) return cached;
    if (fallbackPath) {
      var fallback = await caches.match(fallbackPath, { ignoreVary: true });
      if (fallback) return fallback;
    }
    throw err;
  }
}

self.addEventListener('fetch', function (event) {
  var request = event.request;

  if (mustBypassCache(request)) return; // ağ passthrough (cache YOK)

  var url = new URL(request.url);

  if (request.mode === 'navigate') {
    // Sayfa navigasyonları: network-first + offline fallback sayfası.
    event.respondWith(
      networkFirst(request, '/offline.html').catch(function () {
        return new Response('Offline', {
          status: 503,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }),
    );
    return;
  }

  if (isImmutableStaticAsset(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (isPublicApiPath(url.pathname)) {
    // Public GET API: network-first (tazelik) + offline'da son başarılı yanıt.
    event.respondWith(
      networkFirst(request, null).catch(function () {
        return new Response(
          JSON.stringify({
            error: { code: 'OFFLINE', message: 'Çevrimdışısınız.' },
          }),
          {
            status: 503,
            headers: { 'content-type': 'application/json; charset=utf-8' },
          },
        );
      }),
    );
    return;
  }

  // Diğer same-origin kaynaklar (ikon, manifest, offline.html): cache-first.
  if (
    url.pathname.indexOf('/icons/') === 0 ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/offline.html'
  ) {
    event.respondWith(cacheFirst(request));
  }
  // Geri kalanlar: ağ passthrough (cache YOK).
});
