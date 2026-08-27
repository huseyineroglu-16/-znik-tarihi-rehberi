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
