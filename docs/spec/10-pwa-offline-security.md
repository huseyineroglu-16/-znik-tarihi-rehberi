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
