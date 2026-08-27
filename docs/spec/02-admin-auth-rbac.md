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
