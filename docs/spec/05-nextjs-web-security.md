# 9. Next.js Uygulama Güvenliği

## 9.1 Genel Next.js Güvenlik Kuralları

- Route protection server-side yapılır.
- Middleware yalnızca ilk katman koruma olarak kullanılır; asıl yetki kontrolü server route/handler içinde yapılır.
- Server components mümkün olan yerlerde tercih edilir.
- Client component’lere secret verilmez.
- dangerouslySetInnerHTML zorunlu olmadıkça kullanılmaz.
- Kullanıcı veya admin içerikli string’ler render öncesi sanitize edilir.
- Next.js Image remote domains allowlist tanımlanır.
- Redirect’ler yalnızca internal allowlist ile yapılır.
- Dynamic route parametreleri validate edilir.
- Environment variables server/client ayrımıyla yönetilir.

## 9.2 Route Güvenliği

Public route’lar:

- /
- /{city}
- /{city}/eser/{slug}
- /{city}/rota
- /{city}/rota/olustur
- /{city}/rota/{slug}
- /{city}/kesfet
- /{city}/yemek
- /{city}/mola
- /{city}/koleksiyon
- /{city}/indir

Admin route’lar:

- /admin
- /admin/*

Kurallar:

- /admin route’ları authentication gerektirir.
- /admin route’ları public sitemap’e eklenmez.
- /admin robots.txt ile disallow edilir.
- Admin route’larda layout-level auth guard yeterli değildir; API ve server action seviyesinde de kontrol edilir.

## 9.3 Security Headers

Tüm sayfalarda aşağıdaki header’lar uygulanmalıdır:

- Content-Security-Policy
- X-Content-Type-Options: nosniff
- X-Frame-Options: DENY veya CSP frame-ancestors
- Referrer-Policy: strict-origin-when-cross-origin
- Permissions-Policy: gereksiz browser feature’larını kapat
- Strict-Transport-Security
- Cross-Origin-Opener-Policy önerilir
- Cross-Origin-Resource-Policy uygun şekilde ayarlanır

## 9.4 Content Security Policy

CSP mümkün olduğunca strict olmalıdır.

Önerilen prensipler:

- default-src 'self'
- script-src 'self'
- object-src 'none'
- base-uri 'self'
- frame-ancestors 'none'
- form-action 'self'
- connect-src yalnızca API, analytics ve harita servisleri
- img-src self, data, CDN domain’leri
- media-src CDN domain’leri
- worker-src self
- manifest-src self
- style-src self; inline style gerekiyorsa kontrollü ve minimize şekilde
- upgrade-insecure-requests production’da aktif

CSP raporlama endpoint’i önerilir.

## 9.5 XSS Koruması

- Tüm output encoding framework default’larıyla yapılır.
- Rich text gerekiyorsa strict sanitizer kullanılır.
- Linklerde href scheme whitelist: http, https
- javascript:, data:, file:, vbscript: reddedilir.
- target=_blank linklerde rel="noopener noreferrer" kullanılır.
- URL parametreleri DOM’a kontrolsüz yazılmaz.
- dangerouslySetInnerHTML yalnızca sanitized content için kullanılır.

## 9.6 Open Redirect Koruması

- Redirect hedefleri yalnızca internal path allowlist’ten gelir.
- ?redirect= gibi parametreler doğrulanmadan kullanılmaz.
- QR redirect yalnızca bilinen internal URL üretir.
- External redirect gerekiyorsa explicit whitelist kullanılır.

## 9.7 SSRF Koruması

- Server-side fetch yalnızca allowlisted domain’lere yapılır.
- Kullanıcı/admin tarafından girilen URL’ler server-side fetch edilmez.
- Dış kaynak URL metadata olarak saklanabilir ama server-side içerik çekimi gerekiyorsa domain whitelist ve timeout uygulanır.
- Private IP range’lerine istek engellenir.

## 9.8 Service Worker ve Cache Güvenliği

- Service worker yalnızca public static asset’leri cache’ler.
- Admin sayfaları cache’lenmez.
- Authenticated API response’ları cache’lenmez.
- Cache versioning kullanılır.
- Eski cache’ler temizlenir.
- Cache integrity için asset hash kullanılır.

---
