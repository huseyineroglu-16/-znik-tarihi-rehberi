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
