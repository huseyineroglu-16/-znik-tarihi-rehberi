# İznik 3D Rehber

İznik 3D Rehber; İznik'in tarihi eserlerini harita tabanlı, 3D modellerle desteklenmiş, çok dilli, sesli anlatımlı ve rota planlamalı bir dijital gezi deneyimine dönüştürmeyi amaçlayan bir Progressive Web App (PWA) projesidir.

> **Proje durumu:** Aktif geliştirme / v1 kapsamı
>
> **Teknik spesifikasyon:** `spec.md` — v1.2, güvenlik odaklı teknik ve güvenlik spesifikasyonu

## Proje Hakkında

İznik'in tarihî mirasını yalnızca statik bilgi sayfalarıyla sunmak yerine; harita, 3D modeller, sesli anlatım, rota planlama, konum tabanlı keşif ve çevrimdışı erişimi tek bir deneyimde birleştirmeyi hedefler.

Uygulama ilk aşamada tek şehir (İznik) için tasarlanmış olsa da mimarisi ileride farklı şehirlere genişlemeye, Mapbox'tan MapLibre'ye geçmeye ve web/PWA uygulamasından Native/Capacitor uygulamasına dönüşmeye uygun olacak şekilde kurgulanmıştır.

## Öne Çıkan Özellikler

- **Tarihî eser haritası:** İznik'teki eserlerin konum tabanlı keşfi
- **3D içerik:** Tarihî yapıların GLB/GLTF modellerinin görüntülenmesi
- **Sesli anlatım:** Eser ve hikâye içeriklerinin sesli sunumu
- **Çoklu dil:** Çok dilli içerik ve çeviri altyapısı
- **Rota planlama:** Hazır rota temaları ve kullanıcı odaklı rota oluşturma
- **Konum tabanlı keşif:** Ön planda canlı konum kullanımı ve yakındaki içerik önerileri
- **Offline deneyim:** PWA, service worker ve versiyonlanmış offline paketleri
- **Favoriler ve rozetler:** Anonim kullanım destekli kişiselleştirme ve gamification
- **QR entegrasyonu:** Tarihî eserlere güvenli QR/deep-link erişimi
- **Fotoğraf noktaları:** Ziyaretçiler için önerilen fotoğraf noktaları
- **Sosyal paylaşım:** İçeriklerin paylaşılabilmesi
- **Yönetim paneli:** Şehir, eser, 3D model, ses, rota, etkinlik, restorasyon, mekan ve medya yönetimi
- **Sponsorlu yemek/mola önerileri:** Tarihî içerikten ayrı, açıkça etiketlenen ve sınırlandırılan öneri sistemi

Bu özellikler v1 kapsamındaki ürün hedefleri olarak tanımlanmıştır; tamamlanma durumu için repository'deki güncel kod ve testler esas alınmalıdır.

## Neden 3D Rehber?

Klasik dijital gezi rehberleri çoğunlukla metin, fotoğraf ve harita katmanında kalır. İznik 3D Rehber ise tarihî mekânları mekânsal bağlamı içinde keşfetmeyi; 3D modeller, sesli anlatım, rota, QR ve offline deneyimi aynı akışta birleştirmeyi hedefler.

Projenin önemli bir tasarım ilkesi de sponsorlu içeriğin tarihî içeriklerin güvenilirliğini etkilememesidir. Sponsorlu mekanlar yalnızca yemek ve mola önerilerinde kullanılmalı ve kullanıcıya açıkça "Sponsorlu" olarak gösterilmelidir.

## Teknik Mimari

```text
                        ┌─────────────────────────┐
                        │        Kullanıcı         │
                        │       Web / PWA         │
                        └────────────┬────────────┘
                                     │
                                     ▼
                        ┌─────────────────────────┐
                        │       Next.js App       │
                        │  UI + Server + API      │
                        └────────────┬────────────┘
                                     │
                    ┌────────────────┼────────────────┐
                    │                │                │
                    ▼                ▼                ▼
              ┌───────────┐    ┌───────────┐   ┌─────────────┐
              │ Database  │    │   Media   │   │  External   │
              │ / Prisma  │    │ CDN/Store │   │  Services   │
              └───────────┘    └───────────┘   └──────┬──────┘
                                                       │
                                      ┌────────────────┼─────────────┐
                                      │                │             │
                                      ▼                ▼             ▼
                                   Mapbox          OpenStreetMap   Analytics
```

Temel mimari prensipleri:

- Tüm yetki kontrolleri server-side yapılır.
- Client tarafından gönderilen hiçbir veri güvenilir kabul edilmez.
- Public API yalnızca `published` içerikleri döndürür.
- Admin API authentication ve authorization gerektirir.
- Least privilege, fail-closed ve defense-in-depth yaklaşımı kullanılır.
- Secret ve API key'ler client bundle içine gömülmez.
- Dış servis çağrıları allowlist, timeout ve retry kurallarına tabidir.
- Public içerik ile admin içerik arasında net izolasyon bulunur.

## Güvenlik Odaklı Tasarım

Güvenlik bu projede sonradan eklenen bir katman değil, özellik geliştirme sürecinin bir parçasıdır.

### Kimlik Doğrulama ve Yetkilendirme

- Admin paneli authentication gerektirir.
- Privileged roller için MFA zorunludur.
- RBAC uygulanır.
- Şehir bazlı erişim kapsamı desteklenir.
- Editor rolü publish yetkisine sahip değildir.
- Pasifleştirilen admin kullanıcılarının oturumları sonlandırılır.
- Kritik işlemler audit log'a yazılır.

### API Güvenliği

- Server-side input validation
- Güvenli hata yönetimi
- Rate limiting
- Pagination ve payload limitleri
- CORS allowlist
- Secure session/cookie policy
- CSRF koruması
- XSS ve injection korumaları
- Open redirect ve SSRF korumaları
- Public içerikte `published` filtreleri

### Dosya ve Medya Güvenliği

3D model, ses ve görsel yüklemeleri ayrı bir güvenlik pipeline'ından geçecek şekilde tasarlanmıştır:

- MIME type doğrulaması
- Magic-byte doğrulaması
- Extension allowlist
- Dosya boyutu ve medya limitleri
- 3D polygon/texture limitleri
- Audio süre sınırı
- Metadata temizleme
- Checksum
- Malware scan
- Quarantine alanı
- Admin onayı

3D modeller için GLB/GLTF, ses için MP3/AAC/WAV/M4A; görseller için JPEG/PNG/WebP/AVIF desteklenmesi planlanmıştır.

### PWA ve Offline Güvenliği

- Admin sayfaları cache'lenmez.
- Authenticated API cevapları cache'lenmez.
- Offline paketleri checksum ile doğrulanır.
- Cache sürümlendirilir ve eski cache temizlenir.
- Local storage/IndexedDB içine secret bırakılmaz.
- Offline paketleri yalnızca yayınlanmış içeriklerden oluşturulur.

### Gizlilik

- Kullanıcı hesabı v1'de zorunlu değildir.
- Anonim kullanım desteklenir.
- Konum varsayılan olarak sunucuda saklanmaz.
- Analytics event'lerinde PII tutulmaz.
- Gereksiz tracking yapılmaması ve veri minimizasyonu hedeflenir.

## Sponsorlu Mekan Sistemi

Sponsorlu içerik yalnızca yemek ve mola önerilerinde kullanılmak üzere tasarlanmıştır.

Temel prensipler:

- Sponsorlu içerik açıkça etiketlenir.
- Tarihî eserlerin sıralamasını veya içeriğini etkilemez.
- Sponsorluk süresi dolduğunda boost uygulanmaz.
- Mesafe/radius sınırı uygulanır.
- Sponsor boost yalnızca server-side hesaplanır.
- Sponsor sonuçlarının toplam listeyi domine etmesini önleyen limitler uygulanır.
- Sponsor analytics event'leri PII içermez.
- Sponsorluk değişiklikleri audit log'a yazılır.

## Çok Şehirli Mimari

Proje İznik ile başlar ancak URL ve veri modeli çok şehirli yapıya hazırlanmıştır.

Örnek URL yapısı:

```text
/iznik
/iznik/eser/ayasofya
/iznik/rota/roma-donemi
/iznik/kesfet
/iznik/yemek
/iznik/mola
/iznik/koleksiyon
/iznik/indir
```

Mimaride ayrıca:

- canonical URL
- hreflang / alternate
- x-default
- published içerik tabanlı sitemap
- admin/api/admin robots kuralları
- güvenli JSON-LD
- güvenli meta alanları
- internal-only redirect kuralları

öngörülmüştür.

## Native Uygulamaya Hazırlık

v1 web/PWA olarak geliştirilirken cihaz özellikleri provider abstraction arkasına alınır. Böylece ileride web implementasyonlarının Capacitor/iOS/Android provider'larıyla değiştirilmesi hedeflenir.

Soyutlanan temel provider'lar:

- MapProvider
- RoutingProvider
- SearchProvider
- GeolocationProvider
- StorageProvider
- AudioProvider
- ShareProvider
- NotificationProvider
- AnalyticsProvider
- PlatformAdapter

## Yönetim Paneli

Admin paneli içerik ve sistem yönetiminin merkezi olarak tasarlanmıştır.

Başlıca modüller:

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

Desteklenen roller arasında Super Admin, Content Admin, Editor, Translator, Sponsor Manager, Analyst ve Viewer bulunur.

## Kullanılan Teknolojiler

| Katman | Teknoloji / yaklaşım |
|---|---|
| Frontend | Next.js, React, TypeScript |
| Web deneyimi | Progressive Web App (PWA) |
| Harita | Mapbox |
| Coğrafi veri | OpenStreetMap |
| 3D | GLB / GLTF |
| Veri erişimi | Prisma |
| Veritabanı | İlişkisel veritabanı katmanı |
| Test | Vitest ve güvenlik odaklı testler |
| CI | GitHub Actions |
| Gelecek native katmanı | Capacitor uyumlu provider abstraction |

## Proje Yapısı

```text
.
├── .github/            # CI workflow'ları
├── .opencode/          # Agent ve skill tanımları
├── docs/               # Mimari ve karar dokümanları
├── prisma/             # Şema, migration ve seed
├── public/             # PWA, ikonlar, service worker ve public asset'ler
├── scripts/            # Build yardımcı script'leri
├── src/
│   ├── app/            # Next.js sayfaları ve API route'ları
│   ├── components/     # UI bileşenleri
│   └── lib/            # Güvenlik, auth, API, SEO, upload ve provider katmanları
├── tasks/              # Geliştirme task şablonları
├── AGENTS.md           # Kodlama ajanı çalışma kuralları
├── spec.md             # Tek kaynak teknik ve güvenlik spesifikasyonu
├── next.config.ts
├── package.json
├── prisma/schema.prisma
└── README.md
```

## Yerel Geliştirme

### Gereksinimler

- **Node.js** >= 20.0.0
- **npm** (Node.js ile birlikte gelir)
- **Veritabanı** (PostgreSQL önerilen)
- **Mapbox public token** (harita görüntüleme için) — [mapbox.com](https://www.mapbox.com/) ücretsiz hesap

---

### ⚡ Hızlı Kurulum (Önerilen)

Tek script ile ortamınızı hazırlayın:

```bash
# 1. Repoyu klonlayın
git clone https://github.com/huseyineroglu-16/-znik-tarihi-rehberi.git
cd -znik-tarihi-rehberi

# 2. Kurulum scriptini çalıştırın
bash scripts/setup-dev.sh
```

Script sırasıyla:
1. `.env.local` oluşturur (`.env.example`'dan kopyalar)
2. `CSRF_SECRET`, `TOTP_SECRET_ENCRYPTION_KEY` ve admin şifresini **otomatik üretir**
3. `npm install` çalıştırır
4. Prisma client'ı oluşturur
5. Eksik değişkenleri (DB, Mapbox) ve nasıl alınacağını gösterir

> **Mapbox token almak:** Script size nasıl alacağınızı adım adım gösterir. Haritasız da geliştirme yapabilirsiniz (rota sağlayıcı `local` olarak ayarlanır).
>
> **Telefonda test için:** Aşağıdaki [Mobil / HTTPS ile Test (ngrok)](#mobil--https-ile-test-ngrok) bölümüne bakın.

---

### Manuel Kurulum (Adım Adım)

```bash
# 1. Repoyu klonlayın
git clone https://github.com/huseyineroglu-16/-znik-tarihi-rehberi.git

# 2. Proje dizinine girin
cd -znik-tarihi-rehberi

# 3. Bağımlılıkları yükleyin
npm install
```

### Ortam Değişkenlerini Ayarlama

**⚠️ ÖNEMLİ:** `.env` ve `.env.*` dosyaları `.gitignore` kapsamındadır ve GitHub'a **ASLA** yüklenmez. Gerçek şifreleriniz / token'larınız sadece sizin bilgisayarınızda kalır.

```bash
# 4. Örnek .env dosyasını kopyalayıp doldurun
cp .env.example .env.local
```

5. `.env.local` dosyasında aşağıdaki değerleri **mutlaka doldurun**:

| Değişken | Nereden alınır | Zorunlu mu? |
|---|---|---|
| `DATABASE_URL` | Kendi veritabanı adresiniz | ✅ Evet |
| `NEXT_PUBLIC_MAPBOX_PUBLIC_TOKEN` | [Mapbox hesabı](https://account.mapbox.com/) → Access tokens | ✅ Evet (harita için) |
| `MAPBOX_SECRET_TOKEN` | Mapbox hesabı → Secret token | ❌ Hayır (rota için) |
| `CSRF_SECRET` | `openssl rand -base64 32` ile üretin | ✅ Evet |
| `TOTP_SECRET_ENCRYPTION_KEY` | `openssl rand -base64 32` ile üretin | ✅ Evet |
| `ADMIN_SEED_EMAIL` | Kendi e-postanız | ✅ Evet (seed için) |
| `ADMIN_SEED_PASSWORD` | Güçlü bir şifre belirleyin | ✅ Evet (seed için) |

> İpucu: `setup-dev.sh` scripti CSRF, TOTP ve admin şifresini otomatik üretir — manuel kurulumda da kullanabilirsiniz:
> ```bash
> bash scripts/setup-dev.sh   # .env.local varsa sadece sırları doldurur
> ```

### Veritabanını Hazırlama

```bash
# 6. Prisma şemasını doğrulayın
npx prisma validate

# 7. Prisma client kodunu oluşturun
npx prisma generate

# 8. Veritabanı migration'ını uygulayın
npx prisma migrate dev

# 9. Seed verisi ekleyin (ilk admin kullanıcısı + örnek içerik)
npm run db:seed
```

### Geliştirme Sunucusunu Başlatma

```bash
# 10. Geliştirme sunucusunu başlatın (http://localhost:3000)
npm run dev

# 11. Admin paneline gidin: http://localhost:3000/admin
#     Admin e-posta ve şifre ile giriş yapın (.env.local içinde)
```

### Mobil / HTTPS ile Test (ngrok)

Geliştirme sunucusunu **telefonunuzdan** veya **HTTPS üzerinden** test etmek için [ngrok](https://ngrok.com/) kullanabilirsiniz.

#### 1. ngrok Hesabı ve Kurulum

```bash
# A — https://ngrok.com adresine gidin
#     → Sağ üstten "Sign up" ile ücretsiz hesap oluşturun (Google ile de olur)
#     → Giriş yapın → sol menüden "Your Authtoken" bölümüne gidin
#     → Size özel auth token'ı kopyalayın (şuna benzer: 2nR9aBcD7eFgHiJkLmOpQrStUvWxYz)

# B — ngrok'u bilgisayarınıza kurun:
#     macOS: brew install ngrok
#     Linux: curl -s https://ngrok-agent.s3.amazonaws.com/ngrok.asc | sudo tee /etc/apt/trusted.gpg.d/ngrok.asc
#            echo "deb https://ngrok-agent.s3.amazonaws.com buster main" | sudo tee /etc/apt/sources.list.d/ngrok.list
#            sudo apt update && sudo apt install ngrok
#     Windows: https://ngrok.com/download → indir, çalıştır
#     Veya npm ile: npm install -g ngrok

# C — Auth token'ı ngrok'a tanıtın (ADIM A'daki token'ı kullanın):
ngrok config add-authtoken 2nR9aBcD7eFgHiJkLmOpQrStUvWxYz
#    Bunu her bilgisayarda bir kere yapmanız yeterli.
```

> **Ücretsiz ngrok limitleri:** 1 tünel, 40 dk/istek süre limiti, rastgele URL. Bunlar geliştirme testi için yeterlidir.

#### 2. Sunucuyu Başlatma

```bash
# 1. Bir terminalde geliştirme sunucusunu başlatın
npm run dev

# 2. Başka bir terminalde ngrok'u açın
ngrok http 3000
#    ↓ Ekranda şuna benzer bir URL göreceksiniz:
#    Forwarding  https://abc123.ngrok-free.app -> http://localhost:3000
```

#### 3. .env.local Ayarlarını Güncelleme

`.env.local` dosyasında aşağıdaki değişiklikleri yapın:

```bash
# ngrok URL'ini buraya yazın (her ngrok açışınızda değişir!)
NEXT_PUBLIC_SITE_URL=https://abc123.ngrok-free.app

# CORS için ngrok URL'ini ekleyin (local de dursun)
API_ALLOWED_ORIGINS=http://localhost:3000,https://abc123.ngrok-free.app
```

> ⚠️ **Her ngrok açışınızda URL değişir.** `.env.local`'i güncelledikten sonra sunucuyu **durdurup yeniden başlatın**: `Ctrl+C` → `npm run dev`

#### 4. Telefondan Test

1. Telefonunuzda **ngrok URL'sini** (https://abc123.ngrok-free.app) açın
2. Aynı WiFi ağında olmanız gerekmez — ngrok her yerden erişim sağlar
3. Admin paneli: https://abc123.ngrok-free.app/admin
4. Admin e-posta ve şifre ile giriş yapın (`.env.local` içindeki bilgiler)

> **İki geliştirici aynı anda ngrok kullanıyorsa:** Her biri kendi ngrok URL'sini alır, kendi `.env.local`'ini günceller — birbirinizi etkilemezsiniz. Sadece GitHub'daki kod ortak, her şey local'de izole.

### Diğer Komutlar

| Komut | Açıklama |
|---|---|
| `npm run dev` | Geliştirme sunucusunu başlatır (Next.js) |
| `npm run build` | Production build oluşturur |
| `npm run start` | Production sunucusunu başlatır |
| `npm run test` | Tüm testleri çalıştırır (Vitest) |
| `npm run typecheck` | TypeScript tip denetimi yapar |
| `npm run prisma:validate` | Prisma şemasını doğrular |
| `npm run prisma:generate` | Prisma client kodunu üretir |
| `npm run db:seed` | Seed verisini yükler |
| `npx prisma studio` | Prisma Studio'yu açar (veritabanı görsel arayüzü) |
| `bash scripts/setup-dev.sh` | Ortam kurulum scripti |

### Şifreler / Sırlar GitHub'a Gitmez — Güvence

Bu projede **hiçbir gerçek şifre, API anahtarı veya secret** GitHub repository'sine yüklenmez. Bunu garanti eden mekanizmalar:

| Mekanizma | Açıklama |
|---|---|
| **`.gitignore`** | `.env`, `.env.*`, `*.log` ve diğer hassas desenler açıkça **git dışı** bırakılmıştır |
| **`.env.example`** | Geliştirme için **güvenli varsayılanlar** içerir ama gerçek sırlar (DB şifresi, Mapbox key, CSRF, TOTP) **boştur** veya script tarafından anında üretilir |
| **`setup-dev.sh`** | CSRF, TOTP ve admin şifresini **bilgisayarınızda** üretir — GitHub'a gitmez |
| **GitHub secret scanning** | CI'da secret scanning çalışır, yanlışlıkla eklenen sırları tespit eder |
| **Proje kuralı** | `spec.md §18.1` gereği sırların client bundle'a, log'a veya repoya girmesi **YASAK** |

**Test:** Repoda `.env` dosyası arayın:
```bash
git ls-files --cached | grep '\.env$'
# → hiçbir sonuç dönmemeli (sadece .env.example görünür)
```

**.env.example'da neler var, neler yok?**

| İçerik | Örnek | Güvenli mi? |
|---|---|---|
| Development varsayılanları | `APP_ENV=development`, `ROUTING_PROVIDER=local`, `ADMIN_SESSION_IDLE_MINUTES=120` | ✅ Evet, sır değil |
| Public NEXT_PUBLIC_ değerler | `NEXT_PUBLIC_SITE_URL=http://localhost:3000` | ✅ Evet, client'a zaten gidiyor |
| Rate limit/upload limit varsayılanları | Yorum satırında, kod içi varsayılan kullanılır | ✅ Evet |
| **DATABASE_URL** | **Boş** — siz doldurun | ❌ Sır |
| **MAPBOX_SECRET_TOKEN** | **Boş** — siz doldurun | ❌ Sır |
| **NEXT_PUBLIC_MAPBOX_PUBLIC_TOKEN** | **Boş** — siz doldurun | ⚠️ Public ama sizin hesabınıza ait |
| **CSRF_SECRET / TOTP_SECRET_ENCRYPTION_KEY** | **Boş** — script üretir | ❌ Sır |
| **ADMIN_SEED_PASSWORD** | **Boş** — script üretir | ❌ Sır |

## Test ve Kalite

Proje, özellikleri yalnızca çalışıyor olmasıyla değil; güvenlik kontrolleriyle birlikte değerlendiren bir kabul yaklaşımı benimser.

Bir feature'ın tamamlanmış kabul edilmesi için hedeflenen kriterler arasında:

- Input validation
- Authorization
- Audit logging
- Güvenli error handling
- Rate limiting
- XSS ve injection testleri
- Upload güvenliği
- Public exposure kontrolü
- Security review
- High/Critical security finding bulunmaması

yer alır.

CI/CD tarafında lint, type check, testler, dependency audit, secret scanning ve benzeri güvenlik kontrollerinin çalıştırılması hedeflenmektedir.

## v1 Kapsamı Dışında

Aşağıdaki konular v1 kapsamına dahil değildir:

- AR / Artırılmış Gerçeklik
- Native uygulama yayını
- Push bildirimleri
- Arka planda kesintisiz konum takibi garantisi
- Zorunlu kullanıcı hesabı
- Sosyal ağ / yorum / puanlama sistemi
- Bilet satışı
- Canlı rehber
- AR gözlük desteği

## Projenin Gelecek Yol Haritası

```text
v1 PWA
  │
  ├── Daha kapsamlı İznik içerikleri
  ├── 3D model ve ses kütüphanesinin genişletilmesi
  ├── Offline paketlerinin geliştirilmesi
  ├── Çok şehirli yapının genişletilmesi
  ├── MapLibre geçişi için provider desteği
  └── Capacitor tabanlı native dönüşüm
```

## Teknik Dokümantasyon

Detaylı mimari, veri modeli, API kuralları, tehdit modeli, güvenlik gereksinimleri, SEO, PWA, native dönüşüm ve kabul kriterleri için:

- [`spec.md`](./spec.md) — Tek kaynak teknik ve güvenlik spesifikasyonu
- [`docs/architecture.md`](./docs/architecture.md) — Mimari dokümantasyon
- [`docs/decisions.md`](./docs/decisions.md) — Mimari kararlar
- [`.opencode/`](./.opencode/) — Agent ve skill yapılandırmaları

## Güvenlik Bildirimi

Bu proje güvenlik odaklı tasarlanmıştır; ancak hiçbir yazılım için mutlak "sıfır açık" garantisi verilmez. Production release öncesinde yüksek/kritik güvenlik bulgularının kapatılması, MFA, audit log, rate limit, security headers, upload pipeline ve API authorization kontrollerinin doğrulanması hedeflenir.

Güvenlik açığı bildirmek için repository'nin GitHub güvenlik/iletişim kanallarını kullanın; hassas bilgileri public issue olarak paylaşmayın.

## Lisans ve İçerik

Projedeki yazılım kodu, 3D modeller, ses kayıtları, görseller ve tarihî içerikler farklı kaynak ve lisanslara tabi olabilir. İçeriklerin kullanım hakkı ve kaynak bilgileri admin/media metadata katmanında tutulacak şekilde tasarlanmıştır.

## Katkı ve Geliştirme Yaklaşımı

Proje güvenlik odaklı geliştirme prensibini benimser. Yeni özelliklerin yalnızca UI düzeyinde değil; validation, authorization, audit, rate limit, privacy ve güvenli hata yönetimi boyutlarıyla birlikte ele alınması amaçlanır.

---

**İznik 3D Rehber — İznik'in tarihî mirasını dijital, etkileşimli ve güvenli bir deneyime dönüştürme projesi.**

## Çift IDE ile Geliştirme (OpenCode + Antigravity)

Bu proje hem **OpenCode** hem de **Google Antigravity** ile geliştirmeye uyumlu olacak şekilde yapılandırılmıştır. İki geliştirici farklı IDE'ler kullanarak aynı repo üzerinde çalışabilir.

### OpenCode Kullanan Geliştirici

OpenCode, ayarlarını `.opencode/` dizininden okur:

- **Ana kurallar:** `AGENTS.md` (proje kök dizininde)
- **Skill'ler:** `.opencode/skills/<name>/SKILL.md`
- **Ajan (agent) tanımları:** `.opencode/agents/<agent-name>.md`
- **Yapılandırma:** `opencode.jsonc`

Hiçbir ek kurulum gerekmez — repoyu klonlayın ve OpenCode ile açın.

### Antigravity Kullanan Geliştirici

Antigravity, ayarlarını `.agents/` dizininden okur:

- **Agent'lar (subagents):** `.agents/agents/<name>.md` — OpenCode'daki 10 agent'ın Antigravity uyumlu versiyonları. Kurallar doğrudan agent'ların system prompt'larına gömülüdür, ayrıca rules dosyası gerekmez.
- **Skill'ler:** `.agents/skills/<name>/SKILL.md` (`.opencode/skills/` dizinine sembolik bağlantı)

**Antigravity 2.0'da projeyi açmak için:**

1. Antigravity 2.0'ı başlatın
2. Sol kenar çubuğundaki **"New Project"** butonuna tıklayın (📁+ simgesi)
3. Proje klasörünü seçin
4. **Create** butonuna tıklayın
5. Artık agent ile çalışabilirsiniz — `.agents/` dizini otomatik tanınır, skill'ler ve subagent'lar hazırdır

**Antigravity CLI kullanan geliştirici için:**

```bash
cd İznik\ Tarihi\ Rehberi
agy start
```

Antigravity CLI `.agents/` dizinini otomatik keşfeder.

> **İlk kurulumda** hem OpenCode hem Antigravity geliştiricileri aynı adımları izler:
> ```bash
> git clone https://github.com/huseyineroglu-16/-znik-tarihi-rehberi.git
> cd -znik-tarihi-rehberi
> bash scripts/setup-dev.sh    # .env.local, sırlar, npm install, Prisma
> npm run dev
> ```
> Daha sonra geliştirmeye IDE'nizde devam edebilirsiniz.

### Skill ve Kural Güncelleme

Yeni bir skill eklerken veya kuralı güncellerken:

1. **OpenCode (ana kaynak):** `AGENTS.md` ve `.opencode/skills/<name>/SKILL.md` dosyasını güncelleyin
2. **Antigravity (eşdeğer):** `.agents/agents/<name>.md` dosyasındaki system prompt'u güncelleyin
3. **Yeni skill eklerken** `.agents/skills/<name>/` sembolik bağlantısını da oluşturun:
   ```bash
   ln -s ../../.opencode/skills/<name> .agents/skills/<name>
   ```

> `.opencode/` **kanonik (ana) kaynaktır.** `.agents/` içindeki sembolik bağlantılar burayı işaret eder. Skill içeriği değiştiğinde `.agents/skills/` altında işlem yapmanız gerekmez — sembolik bağlantı otomatik çalışır.
