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
