# 7. Veri Modeli ve Veri Güvenliği

Aşağıdaki entity’ler ana veri modelini oluşturur. Her entity’de güvenlik ve audit alanları gerektiğinde eklenmelidir.

## 7.1 Ana Entity’ler

- City
- Site
- SiteModel
- MapModel3D
- Audio
- Place
- Sponsorship
- RouteTemplate
- RouteStop
- PhotoPoint
- Event
- RestorationUpdate
- Badge
- UserProgress
- UserBadge
- AdminUser
- AuditLog

## 7.2 Ortak Güvenlik Alanları

Uygun entity’lerde aşağıdaki alanlar bulunmalıdır:

- createdAt
- updatedAt
- createdBy
- updatedBy
- published
- publishedAt
- moderationStatus
- fileChecksum
- malwareScanStatus
- malwareScanAt
- licenseType
- sourceName
- sourceUrl

## 7.3 City

Temel alanlar:

- id
- slug
- name translations
- country
- centerLat
- centerLng
- defaultZoom
- boundingBox
- supportedLangs
- defaultLang
- coverImage
- themeColor
- published
- createdAt
- updatedAt

Güvenlik kuralları:

- slug unique, lowercase, URL-safe olmalıdır.
- published=false şehir public API’de listelenmez.
- supportedLangs whitelist içinde olmalıdır.
- coverImage güvenli medya pipeline’ından geçmelidir.

## 7.4 Site

Temel alanlar:

- id
- cityId
- slug
- name translations
- alternativeNames
- category
- periods
- shortDescription translations
- longDescription translations
- story translations
- childDescription translations
- location
- address
- visitDurationMin
- openingHours
- ticket
- accessibility
- restorationStatus
- priority
- featured
- published
- metaTitle
- metaDescription
- coverImage
- gallery
- createdAt
- updatedAt

Güvenlik kuralları:

- slug cityId içinde unique olmalıdır.
- published=false site public API’de görünmez.
- Tüm translation alanları sanitize edilir.
- location WGS84 formatında ve validate edilmiş olmalıdır.
- gallery URL’leri yalnızca izin verilen CDN/storage domain’lerinden gelir.
- metaTitle/metaDescription XSS riskine karşı sanitize edilir.

## 7.5 SiteModel

Temel alanlar:

- id
- siteId
- cityId
- period
- name translations
- description translations
- glbUrl
- lowGlbUrl
- posterUrl
- thumbnail
- fileSizeKB
- polygonCount
- sourceName
- sourceUrl
- licenseType
- published
- malwareScanStatus
- fileChecksum

Güvenlik kuralları:

- glbUrl yalnızca güvenli CDN/storage kaynağından olabilir.
- Dosya upload sonrası checksum kaydedilir.
- Malware scan negatif olmadan publish edilmez.
- Model metadata alanları sanitize edilir.

## 7.6 MapModel3D

Temel alanlar:

- id
- cityId
- siteId nullable
- name translations
- description translations
- category
- location
- rotationX/Y/Z
- scale
- altitudeOffset
- minZoom
- maxZoom
- glbUrl
- lowGlbUrl
- posterUrl
- thumbnail
- sourceName
- sourceUrl
- licenseType
- published
- malwareScanStatus
- fileChecksum

Güvenlik kuralları:

- Model yalnızca published ise haritada görünür.
- location validate edilir.
- minZoom/maxZoom makul aralıkta olmalıdır.
- Dış kaynak URL’leri allowlist ile kontrol edilir.

## 7.7 Audio

Temel alanlar:

- id
- cityId nullable
- siteId nullable
- lang
- type
- title translations
- url
- durationSec
- transcript translations
- sourceName
- sourceUrl
- licenseType
- isPrimary
- published
- malwareScanStatus
- fileChecksum

Güvenlik kuralları:

- lang ISO whitelist ile doğrulanır.
- type whitelist: audio_guide, story, child, intro, short_info
- transcript sanitize edilir.
- Audio URL public CDN’den sunulur; admin private dosyaları doğrudan public’e açılmaz.

## 7.8 Place

Temel alanlar:

- id
- cityId
- slug
- name translations
- category
- tags
- description translations
- location
- address
- phone
- website
- menuUrl
- instagram
- priceLevel
- openingHours
- images
- accessibility
- familyFriendly
- outdoor
- indoor
- toilet
- parking
- published
- createdAt
- updatedAt

Güvenlik kuralları:

- phone normalize edilir.
- website/menuUrl/instagram yalnızca http/https kabul eder.
- javascript:, data:, file: scheme’leri reddedilir.
- images güvenli medya pipeline’ından geçer.
- published=false place public API’de görünmez.

## 7.9 Sponsorship

Temel alanlar:

- id
- placeId
- campaign translations
- active
- startDate
- endDate
- priority
- radiusMeters
- label translations
- createdAt
- updatedAt

Güvenlik kuralları:

- endDate geçmişse sponsorluk aktif sayılmaz.
- radiusMeters pozitif ve bounded olmalıdır.
- priority integer ve bounded olmalıdır.
- label boş olamaz.
- Sponsor değişiklikleri audit log’a yazılır.
- Sponsor boost server-side hesaplanır; client’tan gelen boost parametresi kabul edilmez.

## 7.10 RouteTemplate ve RouteStop

RouteTemplate alanları:

- id
- cityId
- slug
- name translations
- description translations
- theme
- transport
- durationMin
- difficulty
- accessible
- featured
- published
- geometry
- createdAt
- updatedAt

RouteStop alanları:

- id
- routeId
- siteId nullable
- placeId nullable
- photoPointId nullable
- order
- visitTimeMin
- note translations

Güvenlik kuralları:

- Tüm duraklar aynı cityId içinde olmalıdır.
- order integer ve sıralı olmalıdır.
- transport whitelist: walking, car, bike
- published=false rota public’te görünmez.
- note alanları sanitize edilir.

## 7.11 UserProgress ve UserBadge

UserProgress alanları:

- id
- anonymousId
- cityId nullable
- siteId nullable
- visited
- visitedAt
- source
- favorites
- settings
- createdAt
- updatedAt

UserBadge alanları:

- id
- anonymousId
- badgeId
- earnedAt

Güvenlik kuralları:

- anonymousId UUID olmalı, e-posta veya cihaz kimliği içermemelidir.
- Kullanıcı konumu varsayılan olarak progress içinde saklanmaz.
- favorites ve settings JSON alanları validate edilir.
- Progress endpoint’leri rate limit edilir.
- PII toplanmamalıdır.

## 7.12 AdminUser ve AuditLog

AdminUser alanları:

- id
- email
- name
- role
- cityAccess
- isActive
- mfaEnabled
- lastLoginAt
- createdAt
- updatedAt

AuditLog alanları:

- id
- actorId
- action
- entityType
- entityId
- cityId
- beforeData
- afterData
- ipAddress
- userAgent
- requestId
- result
- createdAt

Güvenlik kuralları:

- AdminUser email unique olmalıdır.
- mfaEnabled alanı zorunlu takip edilir.
- Audit log append-only olmalıdır.
- Audit log’da password, token, secret, full sensitive PII tutulmaz.

---
