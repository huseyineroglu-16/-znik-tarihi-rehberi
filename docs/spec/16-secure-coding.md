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
