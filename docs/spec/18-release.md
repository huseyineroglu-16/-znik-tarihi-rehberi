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
