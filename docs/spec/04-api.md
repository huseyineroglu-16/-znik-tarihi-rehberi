# 8. API Spesifikasyonu ve API Güvenliği

## 8.1 API Genel Kurallar

Base URL:

- /api

Dil:

- ?lang=tr
- ?lang=en

Pagination:

- ?page=1
- ?pageSize=20

Zorunlu API kuralları:

- Public API token gerektirmez.
- Admin API authentication ve authorization gerektirir.
- Tüm API input’ları server-side validate edilir.
- Tüm API response’ları yalnızca gerekli alanları döndürür.
- Draft/unpublished içerik public API’de dönmez.
- Hata response’ları stack trace içermez.
- API error formatı tutarlıdır.
- Request payload boyutu sınırlandırılır.
- Pagination pageSize maksimum 100 ile sınırlandırılır.
- Rate limiting tüm endpoint’lerde uygulanır.
- HTTPS production’da zorunludur.
- CORS yalnızca izin verilen origin’lere açık olmalıdır.
- Wildcard CORS with credentials yasaktır.
- API versioning önerilir: /api/v1 veya header-based.

## 8.2 Hata Formatı

API hata response’ları aşağıdaki yapıda olmalıdır:

- error.code
- error.message
- error.details

Güvenlik kuralları:

- message kullanıcıya genel ve güvenli olmalıdır.
- details yalnızca validation alan hataları gibi güvenli bilgiler içermelidir.
- Internal exception mesajları client’a gönderilmez.

## 8.3 Public API Endpoint Listesi

| Method | Path | Açıklama | Güvenlik |
|---|---|---|---|
| GET | /api/cities | Aktif şehir listesi | Sadece published |
| GET | /api/cities/{citySlug} | Şehir detayı | published kontrolü |
| GET | /api/cities/{citySlug}/sites | Eser listesi | published, pagination, bbox validation |
| GET | /api/cities/{citySlug}/sites/{siteSlug} | Eser detayı | published, slug validation |
| GET | /api/cities/{citySlug}/map-models | Harita 3D modelleri | published, zoom/bbox validation |
| GET | /api/cities/{citySlug}/routes | Rota listesi | published |
| GET | /api/cities/{citySlug}/routes/{routeSlug} | Rota detayı | published |
| GET | /api/cities/{citySlug}/places | Mekan listesi | published, radius validation |
| GET | /api/cities/{citySlug}/places/{placeSlug} | Mekan detayı | published |
| GET | /api/recommendations/nearby | Yakındaki yemek/mola önerileri | sponsor limitleri server-side |
| POST | /api/routes/optimize | Durak optimizasyonu | input validation, rate limit |
| GET | /api/search | Arama | query length limit, injection protection |
| POST | /api/progress | Kullanıcı progress kaydı | anonymousId validation, rate limit |
| POST | /api/analytics/event | Analytics event | schema validation, PII yok |
| GET | /api/qr/{citySlug}/{siteSlug} | QR redirect | internal redirect only |

## 8.4 Admin API Endpoint Listesi

| Method | Path | Açıklama | Güvenlik |
|---|---|---|---|
| GET/POST | /api/admin/cities | Şehir listesi/oluşturma | auth + RBAC |
| GET/PATCH/DELETE | /api/admin/cities/{id} | Şehir işlemleri | auth + city access |
| GET/POST | /api/admin/sites | Eser listesi/oluşturma | auth + RBAC |
| GET/PATCH/DELETE | /api/admin/sites/{id} | Eser işlemleri | auth + city access |
| POST | /api/admin/sites/{id}/models | Model yükle | upload security |
| POST | /api/admin/map-models | Bağımsız 3D model | upload security |
| POST | /api/admin/audios | Ses yükle | upload security |
| GET/POST | /api/admin/places | Mekan işlemleri | auth + RBAC |
| POST | /api/admin/places/{id}/sponsorships | Sponsorluk oluştur | audit + validation |
| PATCH | /api/admin/sponsorships/{id} | Sponsorluk güncelle | audit + date validation |
| GET/POST | /api/admin/routes | Rota işlemleri | auth + city access |
| PATCH | /api/admin/routes/{id} | Rota güncelle | auth + validation |
| DELETE | /api/admin/routes/{id} | Rota sil (hard delete, audit zorunlu) | auth + city access + audit |
| POST | /api/admin/qr/generate | QR üret | auth + rate limit |
| GET | /api/admin/analytics/summary | Analitik özet | read-only role |
| GET | /api/admin/audit-logs | Audit log | privileged role |

## 8.5 API Güvenlik Kontrolleri

### Input Validation

- Tüm string alanlarda uzunluk limiti olmalıdır.
- Tüm enum alanlar whitelist ile doğrulanmalıdır.
- lat/lng sayısal range kontrolü yapılmalıdır.
- bbox formatı doğrulanmalıdır.
- lang parametresi desteklenen dillerden biri olmalıdır.
- page ve pageSize pozitif integer olmalıdır.
- Bilinmeyen alanlar ya reddedilmeli ya da ignore edilmelidir.
- JSON body parse hataları güvenli şekilde döndürülmelidir.

### Output Security

- Response’larda yalnızca gerekli alanlar döner.
- Admin internal id’leri public’te zorunlu değilse expose edilmez.
- Draft içerik sızdırılmaz.
- Media URL’leri güvenli domain’den gelir.
- HTML response üretilmez; JSON tercih edilir.

### Rate Limiting

Önerilen limitler config-driven olmalıdır:

- Public read endpoint: IP başına makul limit
- Search: daha sıkı limit
- Progress/analytics: anonymousId ve IP bazlı limit
- Admin login: çok sıkı limit
- Admin upload: kullanıcı ve IP bazlı limit
- QR redirect: abuse önleyici limit

Rate limit response:

- HTTP 429
- Retry-After header mümkünse verilir
- Generic message döner

### CORS

- Production’da CORS origin listesi explicitly tanımlanır.
- Credentials gerekiyorsa wildcard origin kullanılmaz.
- Preflight cache süresi makul tutulur.

### HTTPS ve Transport Security

- Production’da HTTP istekleri HTTPS’e yönlendirilir.
- HSTS header uygulanır.
- TLS 1.2+ zorunludur.
- Insecure cipher’lar kapatılır.

---
