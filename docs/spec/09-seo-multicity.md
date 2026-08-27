# 13. Çok Şehirli URL ve SEO Güvenliği

## 13.1 URL Stratejisi

- /{citySlug}
- /{citySlug}/eser/{siteSlug}
- /{citySlug}/rota/{routeSlug}
- /{citySlug}/kesfet
- /{citySlug}/yemek
- /{citySlug}/mola
- /{citySlug}/koleksiyon
- /{citySlug}/indir
- /admin
- /admin/*

Varsayılan giriş:

- / → /iznik

## 13.2 URL Güvenlik Kuralları

- citySlug whitelist veya DB doğrulamasından geçer.
- siteSlug, routeSlug, placeSlug URL-safe lowercase olmalıdır.
- Path traversal karakterleri reddedilir.
- Double slash veya encoded bypass denemeleri normalize edilir.
- Unknown city/site için güvenli 404 döner.
- Draft içerik URL tahminiyle erişilemez.

## 13.3 Canonical ve Alternate

- Canonical URL server-side trusted host üzerinden üretilir.
- User-controlled canonical olmaz.
- hreflang desteklenen dillerle sınırlandırılır.
- x-default tanımlanır.

## 13.4 Sitemap Güvenliği

- Sitemap yalnızca published içerik içerir.
- Admin route’ları sitemap’e girmez.
- Draft şehir/site/rota sitemap’e girmez.
- Sitemap cache invalidation desteklenir.

## 13.5 robots.txt

- Public içerikler allow
- /admin disallow
- /api/admin disallow
- Hassas internal endpoint’ler disallow

## 13.6 Structured Data Güvenliği

- JSON-LD alanları sanitized DB verisinden üretilir.
- Kullanıcı/admin input’ları escape edilir.
- OpeningHours, priceRange gibi alanlar validate edilir.
- External script içeren structured data kullanılmaz.

## 13.7 Meta Tags Güvenliği

- title ve meta description XSS içermez.
- og:image yalnızca CDN domain’inden gelir.
- og:url trusted canonical URL kullanır.
- Meta alanları length limit içerir.

## 13.8 Redirect Kuralları

Güvenli redirect örnekleri:

- /eser/yesil-cami → /iznik/eser/yesil-cami
- /site/yesil-cami → /iznik/eser/yesil-cami
- /iznik/e/yesil-cami → /iznik/eser/yesil-cami?src=qr

Kurallar:

- Redirect target internal allowlist ile üretilir.
- Query parametreleri redirect target’ı manipüle edemez.
- Open redirect yasaktır.

---
