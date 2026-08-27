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
