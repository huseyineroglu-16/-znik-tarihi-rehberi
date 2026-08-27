# 10. Dosya Yükleme ve Medya Güvenliği

Bu proje için dosya yükleme en kritik güvenlik alanlarından biridir.

## 10.1 Genel Upload Kuralları

- Upload yalnızca authenticated admin kullanıcıları tarafından yapılır.
- Upload endpoint’leri RBAC ile korunur.
- Upload öncesi client-side ön kontrol yapılabilir ama asıl kontrol server-side olur.
- Dosya adı rastgele yeniden üretilir.
- Orijinal dosya adı metadata olarak saklanabilir ama URL/path olarak kullanılmaz.
- Dosyalar uygulama kök dizinine yazılmaz.
- Mümkünse object storage ve CDN kullanılır.
- Upload edilen dosya execute edilemez.
- Quarantine ve production storage ayrılır.
- Her dosya için checksum kaydedilir.
- Her dosya için malware scan durumu kaydedilir.

## 10.2 İzin Verilen Dosya Türleri

### Görseller

İzin verilenler:

- JPEG
- PNG
- WebP
- AVIF

Yasak:

- SVG varsayılan olarak yasak
- SVG gerekiyorsa çok sıkı sanitize edilmeden kullanılmaz

### 3D Modeller

İzin verilenler:

- GLB
- GLTF

Tercih:

- GLB tercih edilir.
- GLTF external dependency içeriyorsa tüm kaynaklar allowlist’e alınır.

### Ses

İzin verilenler:

- MP3
- AAC
- WAV
- M4A

## 10.3 Dosya Doğrulama

Zorunlu kontroller:

- MIME type kontrolü
- Magic bytes kontrolü
- Dosya uzantısı whitelist kontrolü
- Maksimum dosya boyutu kontrolü
- Görsel boyut limitleri
- 3D model polygon/texture limitleri
- Audio süre limiti
- Bozuk dosya kontrolü
- Metadata temizliği

Önerilen limitler config-driven olmalıdır:

- Görsel: 10 MB
- Ses: 50 MB
- GLB: 100 MB
- Poster/thumbnail: daha düşük limit

## 10.4 Malware Taraması

- Yüklenen her dosya malware scan’e gönderilir.
- Scan sonucu DB’de saklanır.
- Scan negatif olmadan dosya public publish edilmez.
- Scan başarısız olursa dosya quarantine’da kalır.
- Admin quarantine durumunu görebilir.

## 10.5 3D Model Güvenliği

- GLB/GLTF parse işlemi güvenli library ile yapılır.
- Model içinde script/external URI beklenmedik şekilde çalıştırılmaz.
- Texture’lar güvenli image türlerinde olmalıdır.
- Model viewer sandboxed context içinde çalışmalıdır.
- Model yalnızca CDN/storage domain’inden yüklenir.
- Model checksum ile integrity kontrolü yapılmalıdır.
- Çok büyük modeller için low-poly versiyon zorunlu olabilir.

## 10.6 Ses Güvenliği

- Ses dosyaları streaming ile oynatılır.
- Metadata sanitize edilir.
- Transcript alanları XSS’e karşı temizlenir.
- Ses URL’leri signed/public policy’ye göre yönetilir.
- Audio playback provider abstraction arkasında olmalıdır.

## 10.7 EXIF ve Metadata Gizliliği

- Yüklenen görsellerden GPS ve hassas EXIF verileri kaldırılır.
- Kamera seri numarası gibi alanlar temizlenir.
- Orijinal metadata gerekiyorsa admin tarafında private tutulur.

---
