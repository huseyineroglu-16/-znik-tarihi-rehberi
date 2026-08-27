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
