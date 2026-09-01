# İznik 3D Rehber — Güvenlik Odaklı Spec

Proje adı: İznik 3D Rehber  
Versiyon: 1.2  
Durum: Draft  
Son güncelleme: 2026  
Belge türü: Tek kaynak teknik ve güvenlik spesifikasyonu  

Bu doküman aşağıdaki başlıkları tek dosyada birleştirir:

- Proje kapsamı ve mimari prensipler
- Güvenlik mimarisi ve tehdit modeli
- Admin paneli ekran listesi ve bilgi mimarisi
- Güvenlik gereksinimli veri modeli
- API / OpenAPI taslağı ve API güvenliği
- Next.js proje klasör yapısı ve web güvenliği
- TypeScript servis ve provider interface gereksinimleri
- Sponsorlu mekan ranking algoritması ve sponsorluk güvenliği
- Çok şehirli URL ve SEO planı
- PWA’dan Native/Capacitor dönüşüm dokümanı
- Güvenli yazılım geliştirme kuralları
- Güvenlik testleri, checklist ve kabul kriterleri

## 0. Kodlama Ajanı İçin Talimat

Bu doküman kodlama ajanı için bağlayıcıdır.

- “ZORUNLU” veya “MUST” yazan her madde implemented edilmelidir.
- “YASAK” veya “MUST NOT” yazan hiçbir desen kullanılmamalıdır.
- “ÖNERİ” veya “SHOULD” maddeleri mümkün oldukça uygulanmalıdır.
- Güvenlik kontrolü olmayan özellik “tamamlandı” sayılmaz.
- Her modül için input validation, authorization, audit log ve hata yönetimi birlikte yazılmalıdır.
- Public API sadece published içerik döndürmelidir.
- Admin API sadece authenticated ve authorized admin kullanıcılarına açık olmalıdır.
- Hiçbir secret, API key, token veya private config client bundle içine gömülmemelidir.
- Her dosya yükleme işlemi tür, boyut, MIME, magic-byte, virüs taraması ve admin onayı kontrollerinden geçmelidir.
- Her state değiştiren admin işlemi audit log’a yazılmalıdır.
- Security header’lar, rate limit, CSRF koruması ve XSS koruması olmadan admin paneli canlıya alınmamalıdır.
- Bu dokümandaki güvenlik maddeleri test edilmeden release yapılmamalıdır.

---

# 1. Genel Proje Özeti

İznik 3D Rehber; İznik’teki tarihi eserleri harita tabanlı, 3D modellerle desteklenmiş, çok dilli, sesli anlatımlı ve rota planlamalı bir deneyimle sunan PWA uygulamasıdır.

Uygulama v1’de PWA olarak çalışır. İleride Native/Capacitor dönüşümüne uygun servis soyutlamasıyla tasarlanır.

Sistem tek şehirle başlar ancak çok şehirli mimariye hazırdır. Harita altyapısı Mapbox ile başlar, ileride MapLibre’ye geçiş mümkün olmalıdır.

3D modeller ve ses kayıtları dış kaynaklardan temin edilir ve admin paneli üzerinden yönetilir. Sponsorlu içerikler yalnızca yemek/mola önerilerinde kullanılır ve açıkça etiketlenir. Tarihi içerikler sponsorluklardan bağımsız tutulur.

## 1.1 Güvenlik Hedefleri

Bu projede güvenlik hedefleri şunlardır:

1. Kimlik doğrulama ve yetkilendirme açıklarını kapatmak.
2. Admin panelini yetkisiz erişime karşı korumak.
3. Public API’yi yalnızca güvenli, published ve doğrulanmış içerikle sınırlandırmak.
4. Dosya yükleme kaynaklı açıkları engellemek.
5. XSS, SQL injection, SSRF, open redirect, CSRF, path traversal ve insecure deserialization gibi yaygın web açıklarını önlemek.
6. Sponsorlu içeriklerin tarihi içerikleri etkilemesini engellemek.
7. Kullanıcı gizliliğini korumak ve mümkün olduğunca anonim kullanım sağlamak.
8. Üçüncü taraf servis bağımlılıklarını güvenli şekilde yönetmek.
9. Offline paketlerin bütünlüğünü doğrulamak.
10. Native dönüşümde cihaz izinlerini ve veri depolamayı güvenli hale getirmek.
11. Audit log, rate limit, monitoring ve incident response süreçlerini tanımlamak.
12. Tedarik zinciri ve bağımlılık güvenliğini sağlamak.

Mutlak “sıfır açık” garantisi verilemez; ancak bu dokümandaki kontroller uygulanmadan hiçbir modül production’a alınmamalıdır.

---

# 2. v1 Kapsamı

## 2.1 v1’de Olacaklar

- PWA web uygulaması
- Next.js frontend
- Mapbox harita altyapısı
- OpenStreetMap coğrafi verisi
- Tarihi eser haritası
- Eser detay sayfaları
- Dış kaynaklı 3D model yükleme ve gösterme
- Dış kaynaklı ses kaydı yükleme ve oynatma
- Çoklu dil desteği
- Sesli anlatım
- Rota oluşturma
- Ön planda canlı konum takibi
- Temel offline mod
- Favoriler
- Hazır rota temaları
- QR kod entegrasyonu
- Gamification / rozetler
- Fotoğraf noktaları
- Sosyal paylaşım
- Admin paneli
- Sponsorlu yemek ve mola önerileri
- Çok şehirli mimari hazırlığı
- MapLibre geçiş hazırlığı
- Native dönüşüm hazırlığı
- Güvenli kimlik doğrulama ve RBAC
- Güvenli dosya yükleme ve medya yönetimi
- API güvenliği
- Audit log
- Rate limiting
- Security header’lar
- Gizlilik ve veri minimizasyonu

## 2.2 v1 Kapsamında Olmayanlar

- AR / Artırılmış Gerçeklik modu
- Native uygulama yayını
- Push bildirimleri
- Arka planda kesintisiz konum takibi garantisi
- Kullanıcı hesabı zorunluluğu
- Sosyal ağ / yorum / puanlama
- Bilet satışı
- Canlı rehber
- AR gözlük desteği

## 2.3 Güvenlik Kapsamı

v1’de güvenlik kapsamında zorunlu olanlar:

- Admin authentication ve MFA
- Role-based access control
- Public/admin API authorization
- Input validation
- Output encoding
- File upload security
- CSRF koruması
- XSS koruması
- SQL injection koruması
- Open redirect koruması
- SSRF koruması
- Rate limiting
- Audit logging
- Secure session management
- Secure cookie policy
- Security headers
- Secrets management
- Dependency scanning
- Offline package integrity
- Privacy-friendly analytics
- Safe sponsor labeling
- Secure QR redirect
- Secure deep link handling

---

# 3. Temel Mimari Prensipler

1. Uygulama PWA olarak başlar, ileride Native uygulamaya dönüştürülebilir.
2. Harita altyapısı Mapbox ile başlar, ileride MapLibre’ye geçirilebilir.
3. Sistem tek şehirle başlar, ileride çok şehirli olabilir.
4. 3D modeller ve ses kayıtları dış kaynaklardan temin edilir, admin paneli üzerinden yüklenir.
5. Sponsorlu içerikler yalnızca yemek/mola önerilerinde kullanılır ve açıkça etiketlenir.
6. Tarihi içerikler sponsorluklardan bağımsız tutulur.
7. Tüm yetki kontrolleri server-side yapılır.
8. Client’tan gelen hiçbir veriye güvenilmez.
9. Fail-closed prensibi uygulanır: hata durumunda güvenli varsayılan davranış seçilir.
10. Least privilege prensibi uygulanır: her rol yalnızca gerekli minimum yetkiye sahip olur.
11. Defense in depth uygulanır: tek bir güvenlik katmanına güvenilmez.
12. Secrets yalnızca server-side veya secret manager içinde tutulur.
13. Public içerik ile admin içerik izolasyonu net olmalıdır.
14. Tüm kritik işlemler loglanır.
15. Tüm dış servis çağrıları allowlist, timeout ve retry kurallarına tabidir.

---

# 4. Güvenlik Mimarisi ve Tehdit Modeli

## 4.1 Güven Katmanları

Sistemde güven sınırları aşağıdaki gibi tanımlanır:

1. Public Client
   - Tarayıcı/PWA
   - Auth gerektirmeyen public içerik tüketir
   - Anonymous progress gönderebilir
   - Admin paneline erişemez

2. Next.js Application Server
   - Public API ve admin API’yi yönetir
   - Authorization kontrolü yapar
   - Input validation yapar
   - Server-side rendering ve route koruması sağlar
   - Secrets’a yalnızca burada erişilir

3. Database
   - Uygulama sunucusundan gelen doğrulanmış istekleri işler
   - Doğrudan public erişime kapalıdır
   - Least privilege DB user kullanılır

4. Object Storage / CDN
   - Public yayınlanan medya dosyalarını sunar
   - Admin upload quarantine alanı ayrıdır
   - Executable content sunulmaz

5. External Services
   - Mapbox
   - OpenStreetMap
   - Analytics
   - Antivirüs/malware scan servisi
   - Push ileride native’de eklenebilir

6. Admin Users
   - İç kullanıcılar
   - En az yetki prensibiyle yönetilir
   - MFA zorunludur

## 4.2 Tehdit Aktörleri

1. Anonymous attacker
   - API’yi kötüye kullanabilir
   - XSS/injection deneyebilir
   - Rate limit bypass deneyebilir
   - Public endpoint’lerden veri kazımaya çalışabilir

2. Malicious authenticated admin
   - Yetki aşımı deneyebilir
   - Zararlı dosya yüklemeye çalışabilir
   - Sponsorlukları kötüye kullanabilir
   - İçerik bütünlüğünü bozabilir

3. Compromised third-party dependency
   - Supply chain risk
   - Zararlı npm package
   - Bozuk harita/3D viewer kütüphanesi

4. Network attacker
   - MITM
   - Session hijacking
   - Insecure HTTP downgrade

5. Content uploader
   - Zararlı GLB/audio/image yüklemeye çalışabilir
   - Metadata içine zararlı veri gizleyebilir
   - Lisanssız içerik yükleyebilir

## 4.3 STRIDE Tabanlı Tehdit ve Kontroller

| Tehdit | Örnek | Zorunlu Kontrol |
|---|---|---|
| Spoofing | Admin gibi istek gönderme | MFA, secure session, JWT/session validation |
| Tampering | DB veya upload içeriğini değiştirme | Server-side validation, checksum, audit log |
| Repudiation | Admin işlem inkarı | Immutable audit log |
| Information Disclosure | Draft içerik sızması | published=false filtreleri, authz |
| Denial of Service | Aşırı API isteği | Rate limit, payload limit, pagination |
| Elevation of Privilege | Editor’ün publish yapması | RBAC, server-side permission check |

---

# 5. Admin Paneli Bilgi Mimarisi ve Güvenlik Kuralları

Admin paneli uygulamanın içerik yönetim merkezidir. Tüm admin paneli işlevleri authentication, authorization, validation ve audit log ile korunmalıdır.

## 5.1 Roller

| Rol | Yetki Özeti | Güvenlik Kuralı |
|---|---|---|
| Super Admin | Tüm modüller, kullanıcı yönetimi, şehir yönetimi, sistem ayarları | MFA zorunlu, kritik işlemlerde step-up auth, audit log |
| Content Admin | Eser, rota, model, ses, fotoğraf noktası, mekan yönetimi | Sadeceassigned cities, publish yetkisi kontrollü |
| Editor | İçerik oluşturma/düzenleme, yayın isteği gönderme | Publish edemez, sadece draft/request |
| Translator | Çok dilli içerik ve çeviri yönetimi | Sadece translation alanları, publish yok |
| Sponsor Manager | Mekan ve sponsorluk yönetimi | Tarihi içerikleri değiştiremez |
| Analyst | Read-only analytics ve raporlar | Mutation yapamaz |
| Viewer | Sadece görüntüleme | Hiçbir write işlemi yapamaz |

## 5.2 RBAC Zorunlu Kuralları

- Default deny: Tanımlanmamış her yetki reddedilir.
- Role-based permission: Her endpoint ve UI action’ı role göre kontrol edilir.
- City-scoped access: İçerik yönetimi şehir bazlı kısıtlanabilir.
- Separation of duties: Editor publish edemez; publish ayrı yetki ister.
- Admin user’lar shared account olamaz.
- Pasifleştirilen admin’in session’ları iptal edilir.
- Role değişikliği yalnızca Super Admin tarafından yapılır ve audit log’a yazılır.
- Admin panelinde her hassas işlem için re-authentication istenebilir.

## 5.3 Admin Navigasyon Yapısı

- Dashboard
- Şehirler
- Eserler
- 3D Modeller
- Ses Kayıtları
- Rotalar
- Fotoğraf Noktaları
- Mekanlar & Sponsorluklar
- Etkinlikler
- Restorasyon
- QR Kodlar
- Offline Paketler
- Analitik
- Kullanıcılar & Roller
- Audit Log
- Ayarlar
- Güvenlik Ayarları

## 5.4 Admin Ekran Güvenlik Kuralları

### Dashboard

- Metrikler yalnızca kullanıcının yetkili olduğu şehirler için gösterilir.
- Analitik veriler anonimleştirilmiş olmalıdır.
- Dashboard’da secret veya private URL gösterilmez.

### Şehir Yönetimi

- slug unique ve URL-safe olmalıdır.
- published=false şehir public API’de görünmez.
- boundingBox ve center değerleri validate edilir.
- Kapak görseli güvenli upload akışından geçer.

### Eser Yönetimi

- Eserler şehir bazlıdır.
- slug şehir içinde unique olmalıdır.
- published olmayan eser public’te görünmez.
- Çeviri alanları sanitize edilir.
- Konum şehir bounding box dışında ise admin uyarılır; override gerekiyorsa gerekçe loglanır.
- Eser silme işlemi soft delete veya audit’li delete olmalıdır.

### 3D Model Yöketimi

- Yalnızca GLB/GLTF izin verilir.
- Poster zorunludur.
- Dosya boyutu ve polygon limitleri kontrol edilir.
- Model metadata alanları sanitize edilir.
- Model URL’leri yalnızca güvenli CDN/storage alanından gelir.
- Dış kaynaklı model URL’si admin tarafından eklense bile server-side allowlist kontrolü yapılır.
- Model yükleme sonrası malware scan durumu kaydedilir.

### Ses Kayıtları Yönetimi

- MP3/AAC/WAV/M4A izin verilir.
- Süre ve dosya boyutu limiti uygulanır.
- Transcript alanları sanitize edilir.
- Dil kodları whitelist ile doğrulanır.
- Ses dosyaları public yayından önce admin onayından geçer.

### Rota Yönetimi

- Duraklar aynı şehirde olmalıdır.
- Rota slug’ı unique olmalıdır.
- transportMode whitelist ile doğrulanır.
- published rota için description zorunludur.
- Sponsor önerileri rota içeriğini bozamaz.

### Fotoğraf Noktaları Yönetimi

- Konum validate edilir.
- Örnek görsel güvenli upload ile yüklenir.
- bestTime ve bestAngle alanları sanitize edilir.

### Mekanlar & Sponsorluklar

- Sponsorluk tarihi geçmemelidir.
- radiusMeters pozitif ve makul olmalıdır.
- priority integer ve bounded olmalıdır.
- sponsor label boş olamaz.
- Sponsorluk çakışmaları kontrol edilir.
- Sponsor Manager tarihi eser içeriğini değiştiremez.
- Sponsorluk değişiklikleri audit log’a yazılır.

### Etkinlik Yönetimi

- Tarih validation zorunludur.
- URL alanları yalnızca http/https kabul eder.
- javascript:, data:, file: gibi scheme’ler reddedilir.

### Restorasyon Yönetimi

- Durum değerleri whitelist içinde olmalıdır.
- before/after görselleri güvenli upload ile yüklenir.
- Restorasyon geçmişi silinmemeli, append-only olmalıdır.

### QR Kod Yönetimi

- QR URL formatı: /{citySlug}/e/{siteSlug}?src=qr&lang=auto
- QR yönlendirmeleri open redirect’e izin vermemelidir.
- QR redirect yalnızca internal canonical eser URL’sine yönlendirir.
- QR tarama istatistikleri rate limit ile korunur.

### Offline Paket Yönetimi

- Paket versiyonlanır.
- Paket checksum değeri saklanır.
- Paket içeriği yalnızca published varlıklardan oluşur.
- Deprecated paketler güvenli şekilde devre dışı bırakılır.

### Analitik

- Analitik panelleri role-based read-only olur.
- PII gösterilmez.
- IP adresleri mümkünse maskelenir.
- Sponsor analytics eventleri doğrulanır.

### Kullanıcılar & Roller

- Kullanıcı daveti güvenli token ile yapılır.
- Token tek kullanımlık ve kısa ömürlü olur.
- MFA zorunluluğu rol bazında uygulanır.
- Pasifleştirilen kullanıcı hemen oturum kaybeder.

### Audit Log

- Login/logout
- Create/update/delete
- Publish/unpublish
- File upload
- Sponsorship change
- Role change
- Setting change
- Failed login
- Failed authorization
- Rate limit block
- Security scan failures

Audit log alanları:

- actorId
- action
- entityType
- entityId
- cityId
- beforeData summary
- afterData summary
- ipAddress
- userAgent
- requestId
- createdAt
- result success/failure

Audit log kuralları:

- Audit log değiştirilemez veya admin UI’dan silinemez.
- Loglarda secret, token, password, full credit card gibi hassas veriler tutulmaz.
- Log retention politikası tanımlanmalıdır.
- Kritik güvenlik olayları için alarm üretilmelidir.

---

# 6. Kimlik Doğrulama ve Oturum Güvenliği

## 6.1 Public Kullanıcı

- v1’de kullanıcı hesabı zorunlu değildir.
- Favoriler ve rozetler anonymousId ile ilişkilendirilebilir.
- anonymousId rastgele üretilmiş UUID olmalıdır.
- anonymousId kişisel veri içermez.
- Kullanıcı konumu varsayılan olarak server’da saklanmaz.
- Konum yalnızca client tarafında anlık öneri için kullanılır.

## 6.2 Admin Authentication

Zorunlu kurallar:

- Admin paneline erişim için authentication zorunludur.
- Her admin kullanıcısı benzersiz e-posta ile tanımlanır.
- Shared account yasaktır.
- Parola hashing için modern ve güvenli algoritma kullanılır: Argon2id, bcrypt veya scrypt.
- Minimum parola uzunluğu 12 karakter olmalıdır.
- Parola sıfırlama linkleri tek kullanımlık ve kısa ömürlü olmalıdır.
- MFA tüm privileged roller için zorunludur.
- Başarısız login denemeleri rate limit edilir.
- Belirli sayıda başarısız denemeden sonra hesap geçici kilitlenir veya ek doğrulama ister.
- Session idle timeout önerilir: 30 dakika.
- Absolute session timeout önerilir: 8 saat.
- Admin session’ları secure, HttpOnly, SameSite=Lax veya Strict cookie ile taşınır.
- JWT kullanılırsa kısa ömürlü olmalı ve refresh token rotation uygulanmalıdır.
- Admin token’ları localStorage’da tutulmamalıdır; mümkünse HttpOnly cookie tercih edilir.
- Logout işlemi server-side session/token invalidation yapmalıdır.

## 6.3 Yetkilendirme

- Her API route’u server-side authorization kontrolü yapmalıdır.
- UI-level hiding yeterli değildir; backend mutlaka yetki kontrol etmelidir.
- Her mutation endpoint’i rol ve şehir erişimi doğrulamalıdır.
- Read-only roller mutation endpoint’lerine erişemez.
- Admin user’ın erişebildiği cityId listesi server-side enforce edilir.

## 6.4 CSRF Koruması

- Admin panelinde state değiştiren tüm isteklerde CSRF koruması zorunludur.
- SameSite cookie kullanılmalıdır.
- Form POST/PATCH/DELETE işlemlerinde CSRF token doğrulanmalıdır.
- GET istekleriyle mutation yapılmamalıdır.

---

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

# 10. Dosya Yükleme ve Medya Güvenliği

Bu proje için dosya yükleme en kritik güvenlik alanlarından biridir.

## 10.1 Genel Upload Kuralları

- Upload yalnızca authenticated admin kullanıcıları tarafından yapılır.
- Upload endpoint’leri RBAC ile korunur.
- Upload öncesi client-side ön kontrol yapılabilir ama asıl kontrol server-side olur.
- Dosya adı rastgele yeniden üretilir.
- Orijinal dosya adı metadata olarak saklanabilir ama URL/path olarak kullanılmaz.
- Dosyalar uygulama kök dizinine yazılmaz.
- Mümkünse object storage ve CDN kullanılır.
- Upload edilen dosya execute edilemez.
- Quarantine ve production storage ayrılır.
- Her dosya için checksum kaydedilir.
- Her dosya için malware scan durumu kaydedilir.

## 10.2 İzin Verilen Dosya Türleri

### Görseller

İzin verilenler:

- JPEG
- PNG
- WebP
- AVIF

Yasak:

- SVG varsayılan olarak yasak
- SVG gerekiyorsa çok sıkı sanitize edilmeden kullanılmaz

### 3D Modeller

İzin verilenler:

- GLB
- GLTF

Tercih:

- GLB tercih edilir.
- GLTF external dependency içeriyorsa tüm kaynaklar allowlist’e alınır.

### Ses

İzin verilenler:

- MP3
- AAC
- WAV
- M4A

## 10.3 Dosya Doğrulama

Zorunlu kontroller:

- MIME type kontrolü
- Magic bytes kontrolü
- Dosya uzantısı whitelist kontrolü
- Maksimum dosya boyutu kontrolü
- Görsel boyut limitleri
- 3D model polygon/texture limitleri
- Audio süre limiti
- Bozuk dosya kontrolü
- Metadata temizliği

Önerilen limitler config-driven olmalıdır:

- Görsel: 10 MB
- Ses: 50 MB
- GLB: 100 MB
- Poster/thumbnail: daha düşük limit

## 10.4 Malware Taraması

- Yüklenen her dosya malware scan’e gönderilir.
- Scan sonucu DB’de saklanır.
- Scan negatif olmadan dosya public publish edilmez.
- Scan başarısız olursa dosya quarantine’da kalır.
- Admin quarantine durumunu görebilir.

## 10.5 3D Model Güvenliği

- GLB/GLTF parse işlemi güvenli library ile yapılır.
- Model içinde script/external URI beklenmedik şekilde çalıştırılmaz.
- Texture’lar güvenli image türlerinde olmalıdır.
- Model viewer sandboxed context içinde çalışmalıdır.
- Model yalnızca CDN/storage domain’inden yüklenir.
- Model checksum ile integrity kontrolü yapılmalıdır.
- Çok büyük modeller için low-poly versiyon zorunlu olabilir.

## 10.6 Ses Güvenliği

- Ses dosyaları streaming ile oynatılır.
- Metadata sanitize edilir.
- Transcript alanları XSS’e karşı temizlenir.
- Ses URL’leri signed/public policy’ye göre yönetilir.
- Audio playback provider abstraction arkasında olmalıdır.

## 10.7 EXIF ve Metadata Gizliliği

- Yüklenen görsellerden GPS ve hassas EXIF verileri kaldırılır.
- Kamera seri numarası gibi alanlar temizlenir.
- Orijinal metadata gerekiyorsa admin tarafında private tutulur.

---

# 11. Harita, 3D Model ve Üçüncü Taraf Güvenliği

## 11.1 Harita Provider Güvenliği

- Mapbox public token domain-restricted olmalıdır.
- Mapbox secret token hiçbir şekilde client’a gömülmez.
- Mapbox token rotation desteklenmelidir.
- MapLibre geçişinde tile source allowlist tanımlanır.
- Harita stili güvenli kaynaktan yüklenir.
- Sprite/glyph kaynakları allowlist’e alınır.

## 11.2 Model ve Marker Güvenliği

- Harita marker’ları yalnızca public published içerikten oluşur.
- Model layer’lar yalnızca published modelleri gösterir.
- Model tıklama event’leri sanitize edilir.
- Marker metadata içine script injection yapılamaz.

## 11.3 External Link Güvenliği

- Place website/menuUrl/instagram alanları yalnızca http/https kabul eder.
- External linkler target=_blank ile açılıyorsa rel="noopener noreferrer" eklenir.
- Sponsor linkleri open redirect’e yönlendirilmez.

---

# 12. Sponsorlu Mekan Ranking Algoritması ve Güvenlik Kuralları

## 12.1 Temel İlkeler

- Yakınlık çok önemlidir.
- Sponsorlu mekanlar açıkça “Sponsorlu” etiketiyle gösterilir.
- Sponsor içerikler tarihi içerikleri etkilemez.
- Sponsorluk tarihi geçmişse mekan sponsor olarak gösterilmez.
- Çok uzak sponsorlar varsayılan olarak önerilmez.
- Kullanıcı deneyimi yanıltıcı olmamalıdır.
- Sponsor ranking sistemi admin tarafından kontrol edilebilir olmalıdır.
- Sponsor boost yalnızca server-side hesaplanır.
- Client’tan gelen sponsor parametreleri kabul edilmez.

## 12.2 Öneri Türleri

| Tür | Kapsam | Sponsor Türü |
|---|---|---|
| food | Yemek önerileri | restaurant, local_food, breakfast, fast_food |
| break | Mola önerileri | cafe, coffee_shop, tea_garden, dessert_shop, rest_point |

## 12.3 Girdi Parametreleri

Girdi olarak:

- citySlug
- userLocation
- type
- radiusMeters
- limit
- lang
- openNowOnly
- showSponsored

Varsayılanlar:

- radiusMeters = 800
- limit = 10
- openNowOnly = false
- showSponsored = true

Güvenlik:

- type enum whitelist ile doğrulanır.
- radiusMeters bounded olur.
- limit bounded olur.
- userLocation validate edilir.
- lang whitelist ile doğrulanır.

## 12.4 Aday Mekân Filtreleme

Filtreler:

- place.city.slug === citySlug
- place.published === true
- place.category in allowedCategories
- distance <= maxRadius
- activeSponsorship.dateValid === true

Sponsor aktiflik kontrolü:

- activeSponsorship.active === true
- now >= startDate
- now <= endDate

## 12.5 Mesafe Hesaplama

- Haversine formülü kullanılır.
- Mesafe metre cinsinden hesaplanır.
- distanceMeters negatif olamaz.

## 12.6 Skorlama

Skor bileşenleri:

- baseScore
- distance penalty
- openNowBonus
- adminPriorityWeight
- sponsorBoost
- categoryMatchBonus
- featureBonus

Önerilen katsayılar:

- baseScore = 100
- distanceWeight = 60
- openNowBonus = 15
- adminPriorityWeight = 2
- sponsorBoost = 20
- categoryMatchBonus = 10
- featureBonus = 5

## 12.7 Sponsor Boost Kuralları

Sponsor boost yalnızca şu koşullarda uygulanır:

- showSponsored true ise
- sponsorship active ise
- now startDate ve endDate arasında ise
- distance <= sponsorship.radiusMeters ise

Sponsor boost hesaplaması:

- baseSponsorBoost + priority * sponsorPriorityWeight

Önerilen:

- baseSponsorBoost = 15
- sponsorPriorityWeight = 1
- maxSponsorBoost = 30

## 12.8 Sponsor Limitleri

Kullanıcı deneyimini korumak için:

- maxSponsoredResults = 3
- maxSponsoredRatio = 0.3

Örnek:

- limit = 10 ise en fazla 3 sponsorlu sonuç gösterilir.

## 12.9 Sponsorlu Sonuç Yerleştirme

Kurallar:

- Sponsorlu sonuçlar mümkünse ilk 3 içinde gösterilir.
- Sponsorlu sonuç tüm listeyi domine etmez.
- En yakın organik sonuç gizlenmez.
- Kullanıcı sponsorları gizlediyse sponsor gösterilmez.
- Sponsor etiketi görünür olur.
- Sponsor etiketi çoklu dilde gösterilir.

## 12.10 Sponsor Güvenlik Kuralları

- Sponsor campaign alanları sanitize edilir.
- Sponsor label XSS içermez.
- SponsoredLink yalnızca http/https olabilir.
- SponsoredPhone validate edilir.
- Sponsor analytics eventleri rate limit edilir.
- Sponsor tıklama eventleri PII içermez.
- Sponsorluk geçmişi audit log’da tutulur.
- Sponsor Manager tarihi eser içeriklerini değiştiremez.

## 12.11 Sponsor Analytics Eventleri

- sponsor_viewed
- sponsor_clicked
- sponsor_call_clicked
- sponsor_route_added
- sponsor_place_opened

Event payload’da:

- placeId
- sponsorshipId
- campaign
- distanceMeters
- position
- citySlug
- lang

PII yasaktır:

- e-posta
- telefon
- kullanıcı adı
- precise persistent location

---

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

# 14. PWA Güvenliği

## 14.1 Manifest Güvenliği

- Manifest yalnızca gerekli alanları içerir.
- icon URL’leri HTTPS ve güvenli domain’den gelir.
- start_url internal olmalıdır.
- scope doğru tanımlanır.
- display standalone veya fullscreen olabilir.
- Gereksiz permission manifest üzerinden istenmez.

## 14.2 Service Worker Güvenliği

- Service worker HTTPS üzerinde çalışır.
- Cache listesi explicit olur.
- Runtime cache kuralları tanımlıdır.
- Admin API cache’lenmez.
- Authenticated response cache’lenmez.
- Cache version bump ile eski cache temizlenir.
- Service worker update mekanizması güvenli olmalıdır.

## 14.3 Offline Paket Güvenliği

- Offline paketler versiyonlanır.
- Paket checksum içerir.
- Paket yalnızca published içerik içerir.
- Paket indirme HTTPS üzerinden yapılır.
- İndirilen paket aktive edilmeden önce checksum doğrulanır.
- Bozuk paket reddedilir.
- Eski paketler güvenli şekilde silinir.
- Paket içeriği cityId bazlı olur.

## 14.4 Local Storage Güvenliği

- localStorage veya IndexedDB’de secret saklanmaz.
- Token saklanması gerekiyorsa secure storage abstraction kullanılır.
- Favoriler ve ayarlar düşük hassasiyetli kabul edilir.
- Depolanan JSON validate edilir.
- Storage quota hataları yönetilir.
- Kullanıcı verisi silme fonksiyonu sağlanır.

---

# 15. Native / Capacitor Dönüşüm Güvenliği

## 15.1 Strateji

Uygulama v1’de PWA olarak geliştirilir. Tüm cihaz özellikleri servis katmanı arkasına alınır. Böylece ileride:

Web Provider → Capacitor Provider

değişimi yapılabilir.

## 15.2 Provider Soyutlaması

Aşağıdaki provider’lar abstraction arkasında olmalıdır:

- MapProvider
- RoutingProvider
- SearchProvider
- GeolocationProvider
- StorageProvider
- AudioProvider
- ShareProvider
- NotificationProvider
- AnalyticsProvider
- PlatformAdapter

## 15.3 Platform Detection

- Runtime platform detection yapılır.
- Capacitor platformları: ios, android
- Web fallback güvenli olur.
- Feature detection olmadan native plugin çağrılmaz.

## 15.4 Native Güvenlik Kuralları

- Doğrudan browser API kullanımı yasaktır; provider kullanılır.
- Capacitor plugin permission’ları just-in-time istenir.
- Location permission v1’de foreground kullanım içindir.
- Background location garantisi verilmez.
- Secure storage kullanılmalı; plaintext token saklanmamalı.
- Webview hardening uygulanmalı.
- Gereksiz native plugin eklenmemeli.
- Deep link ve universal linkler validate edilmeli.
- QR okutma sonucu gelen URL internal allowlist ile işlenmeli.
- App secret’ları mobile bundle’a gömülmemeli.
- Certificate pinning kritik API iletişimi için değerlendirilmeli.
- Native build’lerde code signing zorunludur.
- Store metadata gizlilik bilgilerini doğru yansıtmalıdır.

## 15.5 Capacitor Plugin Güvenlik Listesi

- Geolocation
- Preferences
- Filesystem
- Share
- Push Notifications
- Network
- Haptics
- Splash Screen
- Status Bar
- App

Kurallar:

- Her plugin minimum version takip edilir.
- Plugin permission flow kullanıcıya açıklanır.
- Kullanıcı izin reddederse uygulama güvenli fallback sunar.

---

# 16. Gizlilik, KVKK ve Veri Koruma

## 16.1 Veri Minimizasyonu

- Kullanıcı hesabı zorunlu değildir.
- Mümkün olan her yerde anonim veri kullanılır.
- Konum varsayılan olarak server’da saklanmaz.
- Analytics event’leri PII içermez.
- IP adresleri mümkünse maskelenir.
- Zorunlu olmayan tracking yapılmaz.

## 16.2 Lokasyon Verisi

- Konum izni kullanıcıdan açık şekilde istenir.
- Konum yalnızca harita, nearby öneri ve rota için kullanılır.
- Arka plan konum takibi v1’de garanti edilmez.
- Konum geçmişi varsayılan olarak tutulmaz.

## 16.3 Favoriler ve Rozetler

- Favoriler local veya anonymousId ile saklanabilir.
- Kullanıcı isterse local veriler temizlenebilir.
- Favoriler public edilmez.
- Rozetler anonymous progress’e bağlı olabilir.

## 16.4 Analytics Gizliliği

- Event payload’da e-posta, ad, telefon, hassas konum yasaktır.
- anonymousId pseudonymous olur.
- Analytics provider varsa veri işleme sözleşmesi yapılır.
- Retention süresi tanımlanır.
- Kullanıcıya gerekiyorsa aydınlatma metni sunulur.

## 16.5 Admin Verileri

- Admin e-posta ve isim bilgisi yalnızca yetkili kişilerce görülür.
- Admin login geçmişi security purpose ile saklanır.
- Admin verileri üçüncü taraflarla paylaşılmaz.

## 16.6 Veri Saklama ve Silme

- Draft içerikler güvenli şekilde saklanır.
- Silinen medya dosyaları storage’dan güvenli şekilde temizlenir.
- Audit log yasal gereksinimlere göre retention’a tabi olur.
- Kullanıcı local verileri için clear data imkanı sağlanır.

---

# 17. Logging, Monitoring ve Incident Response

## 17.1 Security Log Kaynakları

- Failed login
- Failed MFA
- Authorization failure
- Rate limit block
- CSRF failure
- Upload validation failure
- Malware scan failure
- Sponsorship change
- Role change
- Settings change
- Publish/unpublish
- Unexpected API errors

## 17.2 Log İçeriği

Her log kaydında mümkün oldukça:

- timestamp
- requestId
- actorId
- action
- entityType
- entityId
- cityId
- result
- ipAddress
- userAgent
- error code

## 17.3 Log Güvenliği

- Loglar secret içermez.
- Loglar PII minimizasyonu ile saklanır.
- Log access role-based olur.
- Loglar append-only veya immutable storage hedefler.
- Log retention politikası tanımlıdır.

## 17.4 Monitoring ve Alerting

Aşağıdaki durumlar için alert üretilmelidir:

- Kısa sürede çok fazla failed login
- Admin privilege escalation attempt
- Yüksek rate limit block sayısı
- Büyük sayıda upload failure
- Malware scan positive
- Sponsorship configuration anomaly
- API error spike
- Unexpected admin role change

## 17.5 Incident Response

- Security incident severity seviyeleri tanımlanır.
- Critical incident için hızlı patch süreci vardır.
- Compromised admin hesabı pasifleştirilir ve session’lar iptal edilir.
- Zararlı dosya tespitinde dosya quarantine’a alınır ve public erişimi kesilir.
- Data breach durumunda yasal bildirim süreci değerlendirilir.
- Incident post-mortem raporu hazırlanır.

---

# 18. Altyapı, Secrets ve Deployment Güvenliği

## 18.1 Secrets Management

- Secrets repository’ye commit edilmez.
- .env dosyaları .gitignore içinde olmalıdır.
- Production secrets yalnızca secret manager veya güvenli environment variable üzerinden gelir.
- Mapbox secret token, DB password, JWT secret gibi değerler client bundle’a girmez.
- Secret rotation prosedürü tanımlıdır.

## 18.2 Environment Ayrımı

- development
- staging
- production

Kurallar:

- Production verisi development’da kullanılmamalı; gerekiyorsa anonymize edilmelidir.
- Environment bazlı config kullanılır.
- Production’da debug mode kapalıdır.
- Production’da verbose error kapalıdır.

## 18.3 Database Güvenliği

- DB public internet’e doğrudan açık olmaz.
- Least privilege DB user kullanılır.
- Connection pooling güvenli şekilde yönetilir.
- Backup’lar encrypted olur.
- Backup restore testi yapılır.
- Migration’lar kontrollü uygulanır.

## 18.4 Storage/CDN Güvenliği

- Public media CDN üzerinden sunulur.
- Private quarantine alanı public’e kapalıdır.
- CDN cache policy explicit olur.
- Signed URL gerekiyorsa short-lived olur.
- Executable content storage policy ile engellenir.
- Content-Disposition güvenli kullanılır.

## 18.5 Network Güvenliği

- HTTPS zorunlu
- WAF önerilir
- DDoS koruması önerilir
- Admin paneli için IP allowlist opsiyonel ama önerilir
- API gateway veya reverse proxy rate limit desteklemelidir

## 18.6 Container / Deployment Güvenliği

- Base image güncel tutulur.
- Gereksiz package kurulmaz.
- Non-root user ile çalıştırma önerilir.
- Health check tanımlıdır.
- Deployment rollback planı vardır.

---

# 19. Dependency ve Supply Chain Güvenliği

## 19.1 Dependency Kuralları

- package.json ve lockfile version-pinned veya deterministic olmalıdır.
- Yeni dependency eklenmeden önce güvenlik değerlendirmesi yapılır.
- Bilinen vulnerable dependency production’a alınmaz.
- Dependency audit CI’da çalışır.
- Critical vulnerability çıkarsa patch veya mitigation zorunludur.

## 19.2 CI/CD Security Checks

CI pipeline’da olması önerilen kontroller:

- Lint
- Type check
- Unit tests
- Integration tests
- Security unit tests
- Dependency audit
- Secret scanning
- SAST
- License compliance
- Build artifact scan
- Container image scan

## 19.3 Branch Protection

- main branch protected olmalıdır.
- Pull request review zorunludur.
- CI geçmeden merge yapılmamalıdır.
- Security-sensitive changes için ekstra review önerilir.

---

# 20. Güvenli Kodlama Kuralları

## 20.1 Zorunlu Kurallar

- Tüm input server-side validate edilir.
- Tüm output context-aware encode edilir.
- SQL için ORM veya parameterized query kullanılır.
- Authorization server-side yapılır.
- Secrets server-side tutulur.
- File upload whitelist ve scan uygulanır.
- Redirect’ler allowlist ile yapılır.
- Rate limit uygulanır.
- Audit log kritik işlemler için zorunludur.
- Error handling güvenli olmalıdır.
- Fail-closed davranış tercih edilir.
- Time-sensitive işlemlerde server time esas alınır.
- Pagination ve query limitleri uygulanır.
- JSON translation fields sanitize edilir.
- External URL’ler scheme whitelist ile kontrol edilir.

## 20.2 Yasak Kurallar

- Raw SQL injection’a açık string concatenation yasaktır.
- eval veya dynamic code execution yasaktır.
- Unsanitized innerHTML yasaktır.
- Client-side authorization’a güvenmek yasaktır.
- Secret’ları client’a gömmek yasaktır.
- HTTP production kullanımı yasaktır.
- Wildcard CORS with credentials yasaktır.
- Admin panelini robots/sitemap ile indexletmek yasaktır.
- Uploaded dosyayı execute etmek yasaktır.
- User input ile server-side arbitrary URL fetch etmek yasaktır.
- User input ile arbitrary redirect yapmak yasaktır.
- Loglara token/password yazmak yasaktır.
- Debug endpoint’lerini production’da açık bırakmak yasaktır.
- Draft içeriği public API’de döndürmek yasaktır.
- Sponsor boost’u client’tan kabul etmek yasaktır.

---

# 21. Güvenlik Testleri ve Kabul Kriterleri

## 21.1 Authentication Testleri

- Admin login correct password ile başarılı.
- Wrong password reddedilir.
- MFA olmadan admin panele erişim engellenir.
- Session timeout çalışır.
- Logout sonrası session geçersiz olur.
- Failed login rate limit çalışır.
- Password reset token tek kullanımlıktır.
- Pasif admin login olamaz.

## 21.2 Authorization Testleri

- Viewer mutation yapamaz.
- Editor publish yapamaz.
- Translator sadece translation alanlarını günceller.
- Sponsor Manager tarihi eser güncelleyemez.
- City access olmayan admin ilgili city içeriğini göremez.
- Public user admin API’ye erişemez.
- Admin API token’sız erişimde 401 döner.
- Yetkisiz erişimde 403 döner.

## 21.3 API Testleri

- Draft site public API’de dönmez.
- Unpublished city public API’de dönmez.
- Invalid slug 400/404 döner.
- pageSize limit üstü istek reject veya clamp edilir.
- Invalid lang reject edilir.
- Bypass parametreleri etkili olmaz.
- Rate limit sonrası 429 döner.
- Error response stack trace içermez.

## 21.4 XSS Testleri

- Site name alanına script girildiğinde render edilmez.
- Description alanına img onerror girildiğinde temizlenir.
- Sponsor label XSS içeremez.
- Search query DOM’a escape edilmeden yazılmaz.
- URL parametreleri XSS üretmez.

## 21.5 Upload Testleri

- .exe upload reddedilir.
- .js upload reddedilir.
- .html upload reddedilir.
- SVG default reddedilir.
- MIME spoofing reddedilir.
- Magic bytes mismatch reddedilir.
- Büyük dosya reddedilir.
- Malware test dosyası quarantine’a alınır.
- GLB invalid parse reject edilir.
- Audio metadata XSS denemesi temizlenir.

## 21.6 SSRF ve Open Redirect Testleri

- Admin URL alanına internal IP girilmez.
- Server-side fetch yalnızca allowlist domain kabul eder.
- Redirect parametresi external siteye yönlendirmez.
- QR redirect yalnızca internal path üretir.

## 21.7 Sponsor Testleri

- Expired sponsorluk boost almaz.
- Radius dışı sponsor boost almaz.
- showSponsored=false iken sponsor görünmez.
- Sponsor limitleri aşılır mı test edilir.
- Sponsor etiketi tüm dillerde görünür.
- Sponsor tarihi içerik sıralamasını etkilemez.

## 21.8 PWA/Offline Testleri

- Service worker admin cache’lemez.
- Offline pack checksum bozuksa kurulmaz.
- Eski cache temizlenir.
- Offline modda sensitive API çağrısı yapılmaz.

## 21.9 Header Testleri

- CSP header mevcuttur.
- X-Content-Type-Options nosniff vardır.
- HSTS production’da aktiftir.
- X-Frame-Options/CSP frame-ancestors vardır.
- Referrer-Policy uygundur.
- Permissions-Policy gereksiz API’leri kapatır.

## 21.10 Security Acceptance Criteria

Bir feature ancak aşağıdakiler sağlanınca done sayılır:

- Input validation tamam
- Authorization tamam
- Audit log tamam
- Error handling güvenli
- Rate limit uygun
- XSS testleri geçti
- Injection testleri geçti
- Upload varsa upload güvenliği tamam
- Public exposure kontrol edildi
- Security review yapıldı
- High/critical security finding yok

---

# 22. Güvenlik Checklist’leri

## 22.1 MVP Security Checklist

- [ ] Admin authentication kuruldu
- [ ] MFA zorunlu hale getirildi
- [ ] RBAC implement edildi
- [ ] Admin route protection tamam
- [ ] CSRF koruması aktif
- [ ] Security headers aktif
- [ ] HTTPS zorunlu
- [ ] Rate limit aktif
- [ ] Audit log aktif
- [ ] Input validation tüm admin formlarında aktif
- [ ] Public API published filtreleri tamam
- [ ] Error handling stack trace sızdırmıyor
- [ ] Secrets environment/secret manager’da
- [ ] Dependency audit çalışıyor
- [ ] Upload whitelist aktif
- [ ] Malware scan entegrasyonu hazır
- [ ] XSS testleri geçti
- [ ] SQL injection testleri geçti
- [ ] Open redirect testleri geçti
- [ ] SSRF koruması aktif

## 22.2 Admin Panel Security Checklist

- [ ] Tüm admin ekranları role-based
- [ ] City-scoped access kontrol ediliyor
- [ ] Editor publish edemiyor
- [ ] Translator sadece translation alanlarını görüyor
- [ ] Sponsor Manager tarihi içerikleri değiştiremiyor
- [ ] Audit log tüm kritik işlemleri kaydediyor
- [ ] Failed login loglanıyor
- [ ] Pasif admin erişemiyor
- [ ] Admin session timeout çalışıyor
- [ ] Admin API auth kontrolü tamam

## 22.3 Upload Security Checklist

- [ ] MIME whitelist aktif
- [ ] Magic byte kontrolü aktif
- [ ] Extension whitelist aktif
- [ ] Max file size aktif
- [ ] Random filename kullanılıyor
- [ ] EXIF stripping aktif
- [ ] Malware scan aktif
- [ ] Quarantine flow var
- [ ] GLB validation var
- [ ] Audio duration limit var
- [ ] Image dimension limit var
- [ ] Upload audit log var

## 22.4 API Security Checklist

- [ ] Public API sadece published döndürüyor
- [ ] Admin API auth gerektiriyor
- [ ] Pagination limitleri aktif
- [ ] Query param validation aktif
- [ ] Rate limit aktif
- [ ] CORS allowlist aktif
- [ ] Hata mesajları güvenli
- [ ] Request size limit aktif
- [ ] Search injection koruması aktif
- [ ] QR redirect internal
- [ ] Analytics event validation aktif
- [ ] Progress endpoint abuse korumalı

## 22.5 Sponsor Security Checklist

- [ ] Sponsor boost server-side
- [ ] Expired sponsorluk görünmüyor
- [ ] Radius kontrolü çalışıyor
- [ ] Sponsor label zorunlu
- [ ] Sponsor limitleri çalışıyor
- [ ] Sponsor linkleri scheme whitelist ile kontrol ediliyor
- [ ] Sponsor analytics PII içermiyor
- [ ] Sponsor değişiklikleri audit log’da
- [ ] Sponsor içerikleri tarihi içeriklere karışmıyor

## 22.6 PWA Security Checklist

- [ ] HTTPS aktif
- [ ] Service worker scope doğru
- [ ] Admin cache’lenmiyor
- [ ] Auth response cache’lenmiyor
- [ ] Offline pack checksum doğrulanıyor
- [ ] LocalStorage secret içermiyor
- [ ] Manifest start_url güvenli
- [ ] Cache cleanup çalışıyor

## 22.7 Native Readiness Security Checklist

- [ ] Platform adapter hazır
- [ ] Browser API doğrudan kullanılmıyor
- [ ] Geolocation provider soyutlandı
- [ ] Storage provider soyutlandı
- [ ] Audio provider soyutlandı
- [ ] Share provider soyutlandı
- [ ] Deep link validation hazır
- [ ] QR URL handling güvenli
- [ ] Native permission flow tanımlandı
- [ ] Secure storage planı hazır
- [ ] Webview hardening planı hazır
- [ ] App secret’ları bundle dışında
- [ ] Store privacy metadata hazır

---

# 23. Release Güvenlik Politikası

## 23.1 Release Öncesi Zorunlular

- Tüm high/critical security issue kapatılmış olmalı.
- Security checklist’ler tamamlanmış olmalı.
- Admin MFA aktif olmalı.
- Production secrets rotate edilmiş olmalı.
- Backup restore testi yapılmış olmalı.
- Audit log production’da çalışmalı.
- Rate limit production config’leri doğrulanmalı.
- Security header’lar production URL’de doğrulanmalı.
- Upload pipeline staging’de test edilmeli.
- API authorization matrix test edilmeli.

## 23.2 Release Sonrası İzleme

- Failed login oranları izlenir.
- API error oranları izlenir.
- Upload failure oranları izlenir.
- Rate limit block oranları izlenir.
- Audit log anomaly izlenir.
- Sponsorluk değişiklikleri izlenir.
- Dependency vulnerability alert’ları izlenir.

## 23.3 Patch Policy

- Critical vulnerability için acil patch süreci başlatılır.
- High vulnerability için kısa süreli patch planı oluşturulur.
- Medium/low vulnerability backlog’a alınır ve risk değerlendirmesi yapılır.
- Security patch sonrası regression test yapılır.

---

# 24. Kodlama Ajanı İçin Uygulama Önceliği

Kodlama ajanı aşağıdaki sırayla güvenlik kontrollerini ele almalıdır:

1. Authentication ve RBAC temeli
2. Admin route protection ve API authorization
3. Audit log altyapısı
4. Input validation ve error handling
5. Public API published filtreleri
6. Security headers ve HTTPS
7. Rate limiting
8. File upload pipeline
9. Medya storage ve CDN güvenliği
10. Sponsor ranking server-side enforcement
11. PWA/service worker cache güvenliği
12. Offline package integrity
13. Analytics privacy
14. Native abstraction güvenlik kuralları
15. Security testleri ve CI kontrolleri

---

# 25. Tanımlar

- PII: Kişisel olarak tanımlanabilir bilgi
- MFA: Çok faktörlü kimlik doğrulama
- RBAC: Rol tabanlı erişim kontrolü
- CSRF: Cross-Site Request Forgery
- XSS: Cross-Site Scripting
- SSRF: Server-Side Request Forgery
- GLB/GLTF: 3D model formatları
- CDN: Content Delivery Network
- Quarantine: Zararlı veya doğrulanmamış dosyaların izole alanı
- Fail-closed: Hata durumunda erişimi/özelliği güvenli şekilde kapatma
- Allowlist: İzin verilen değerler listesi
- Checksum: Dosya bütünlük değeri
- Audit log: Denetim kaydı

---

# 26. Sonuç

Bu doküman İznik 3D Rehber projesinin v1.2 güvenlik odaklı spesifikasyonudur.

Proje:

- PWA olarak başlar.
- Mapbox ile başlar ama MapLibre geçişine hazırdır.
- Tek şehirle başlar ama çok şehirli büyümeye hazırdır.
- Native uygulamaya dönüşebilecek servis soyutlamasıyla tasarlanır.
- 3D modeller ve sesler dış kaynaklardan gelir, admin paneli üzerinden güvenli şekilde yönetilir.
- Sponsorlu yemek/mola önerileri yakınlık esaslı, limitli ve etiketli şekilde sunulur.
- AR modu v1 kapsamı dışındadır.
- Güvenlik, feature geliştirmenin ayrılmaz parçasıdır.

Bu spesifikasyona göre kod yazan ajan, her modülde authentication, authorization, validation, secure output, audit log, rate limit ve privacy kontrollerini birlikte uygulamak zorundadır.