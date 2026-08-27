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
