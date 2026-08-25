# İznik 3D Rehber v1 — Mimari Blueprint

Sürüm: 1.0 (Blueprint) · Bağlı spec: spec.md v1.2 · Sahip: project-architecture

Bu belge uygulama ajanları için **bağlayıcı** mimari referanstır. spec.md ile çelişki
olursa spec.md kazanır ve çelişki project-architecture'a raporlanır.

Spec referansları: §3 (prensipler), §4 (güven mimarisi), §6 (auth), §7 (veri modeli),
§8 (API), §9 (Next.js güvenliği), §10 (upload), §11 (harita/3D), §12 (sponsor),
§13 (URL/SEO), §14 (PWA), §15 (provider), §18 (altyapı), §24 (öncelik).

---

## 1. Güven Sınırları (Trust Boundaries) — spec §4.1

```
┌───────────────────────────────────────────────────────────────────────────┐
│  [T0] PUBLIC CLIENT (Tarayıcı / PWA)                → GÜVENSİZ            │
│  · Public içerik tüketir, anonymousId ile progress gönderir               │
│  · NEXT_PUBLIC_* değişkenlerinden başka secret görmez                     │
│  · Yetkilendirme KABUL EDİLMEZ (yalnızca UI iyileştirmesi olabilir)       │
└──────────────┬────────────────────────────────────────────────────────────┘
               │ HTTPS + güvenlik header'ları + rate limit
┌──────────────▼────────────────────────────────────────────────────────────┐
│  [T1] NEXT.JS APPLICATION SERVER                     → GÜVEN BOUNDARY #1   │
│  · Tüm yetkilendirme burada (fail-closed, default deny)                   │
│  · Input validation, safe error, CSRF, audit log                          │
│  · Secrets'a yalnızca burada erişilir                                     │
│  ┌────────────────────────┐  ┌────────────────────────┐                   │
│  │ Public yüzey           │  │ Admin yüzey (/admin,   │                   │
│  │ (sayfalar + /api/*)    │  │ /api/admin/*) — auth + │                   │
│  │ Yalnız published       │  │ MFA + RBAC + cityScope │                   │
│  └────────────────────────┘  └────────────────────────┘                   │
└───────┬───────────────────────┬───────────────────────┬───────────────────┘
        │                       │                       │
┌───────▼──────────┐  ┌─────────▼─────────────┐  ┌──────▼──────────────────┐
│ [T2] DATABASE    │  │ [T3] OBJECT STORAGE   │  │ [T4] EXTERNAL SERVICES  │
│ PostgreSQL       │  │ + CDN                 │  · Mapbox (public token,   │
│ · Public erişim  │  │ · quarantine bucket → │  │   domain-restricted)    │
│   kapalı         │  │   public bucket ayrık │  · OSM                     │
│ · Least-priv user│  │ · executable content  │  · Malware scan servisi    │
│ · AuditLog tablo-│  │   yasak               │  · Analytics (PII'sız)     │
│   su append-only │  │ · Signed URL short-   │  Allowlist + timeout +     │
│                  │  │   lived (§18.4)       │  retry (§3.15)             │
└──────────────────┘  └───────────────────────┘  └─────────────────────────┘
        ▲                       ▲                       ▲
        │       Yalnızca [T1] uygulama sunucusu bağlanır (outbound allowlist)
┌───────┴───────────────────────────────────────────────────────────────────┐
│  [T5] ADMIN USERS — iç kullanıcılar; MFA zorunlu, least privilege,       │
│  cityAccess server-side enforce, tüm mutasyonlar audit log'a             │
└───────────────────────────────────────────────────────────────────────────┘
```

Kural: [T0]→[T1] arası her şey untrusted; [T1]→[T2/T3/T4] yalnızca doğrulanmış,
allowlist'li çıkışlarla; [T5] kimlik [T1]'de doğrulanmadan hiçbir ayrıcalık kazanamaz.

---

## 2. Kanonik Sahiplik Haritası (AGENTS.md §4 ile birebir)

| Kanonik konum | Politika sahibi | İçerik |
|---|---|---|
| `src/lib/auth/` | auth-rbac | `requireRole.ts`, `session.ts`, `password.ts` (Argon2id), `mfa.ts` (TOTP), `cityAccess.ts` |
| `src/lib/audit/writeAuditLog.ts` | audit-logging | Tek audit yazıcı; §7.12 şeması; append-only |
| `src/lib/api-security/` | api-security | `validate.ts`, `safeError.ts`, `rateLimit.ts`, `withApiHandler.ts` |
| `src/lib/providers/types.ts` | **project-architecture (bu belge)** | 10 provider sözleşmesi (§15.2) |
| `src/lib/upload/` | upload-media-security | Karantina→doğrulama→tarama→onay→yayın hattı (§10) |
| `src/lib/i18n/` | i18n-content-security (politika) | `languages.ts` whitelist (tr/en), sanitizasyon |
| `src/lib/seo/` | seo-multicity (politika), public-web (impl.) | canonical/hreflang/sitemap/robots/redirect |
| `src/lib/sponsors/` | sponsor-ranking | Server-side skorlama (§12) |
| `src/lib/db/prisma.ts` | backend-api | Tek Prisma client singleton |

**HARD RULE:** Bu primitiflerin kopyası/fork'u/semantik eşdeğer sarmalayıcısı YASAK.
Domain modülleri domain politikası ekleyebilir ama çapraz kesim güvenliği için
kanonik primitifi ÇAĞIRMAK zorundadır.

---

## 3. Next.js Klasör Yapısı (App Router + TypeScript)

```
src/
├── middleware.ts                  # Security header'lar + admin ilk katman gate'i (§9.1: asıl kontrol handler'da)
├── app/
│   ├── page.tsx                   # /  → server-side /iznik redirect (§13.1)
│   ├── [city]/
│   │   ├── page.tsx               # /{city}
│   │   ├── e/[slug]/page.tsx      # ⚠ TÜRETİLMİŞ (§13.8): yalnızca redirect → /{city}/eser/{slug}?src=qr
│   │   ├── eser/[slug]/page.tsx   # /{city}/eser/{slug}
│   │   ├── rota/
│   │   │   ├── page.tsx           # /{city}/rota
│   │   │   ├── olustur/page.tsx   # /{city}/rota/olustur  (statik segment, [slug]'dan önceliklidir)
│   │   │   └── [slug]/page.tsx    # /{city}/rota/{slug}
│   │   ├── kesfet/page.tsx
│   │   ├── yemek/page.tsx
│   │   ├── mola/page.tsx
│   │   ├── koleksiyon/page.tsx
│   │   └── indir/page.tsx
│   ├── admin/                     # §5.3 navigasyonu; layout gate'i YETMEZ (§9.2) — her action'da kontrol
│   │   ├── layout.tsx, page.tsx   # Dashboard
│   │   ├── cities/, sites/[id]/, models/, audios/, routes/, photo-points/,
│   │   ├── places/, sponsorships/, events/, restoration/, qr/,
│   │   ├── offline-packages/, analytics/, users/, audit-logs/,
│   │   └── settings/, security/
│   ├── api/                       # §6'daki API haritası (aşağıda)
│   ├── sitemap.ts, robots.ts, manifest.ts   # seo-multicity kuralları; admin YASAK (§13.4–13.5)
│   └── offline/                   # service worker kaynağı (map-3d-pwa sahipliğinde)
├── components/                    # public-web + map-3d-pwa (harita bileşenleri provider arkasında)
├── lib/                           # §2'deki kanonik konumlar
└── types/                         # paylaşılan domain tipleri (DTO'lar)
```

**Rezerve slug'lar (savunma derinliği):** `citySlug` adı `admin`, `api`, `e` olamaz;
`routeSlug` adı `olustur` olamaz. Statik segment önceliğine GÜVENİLMEZ — slug
validasyonu server-side whitelist/DB doğrulamasıdır (§13.2).

---

## 4. Sayfa Route Haritası — spec §9.2 ile birebir

| Spec route | Dosya | Not |
|---|---|---|
| `/` | `app/page.tsx` | → `/iznik` redirect (§13.1) |
| `/{city}` | `app/[city]/page.tsx` | published city kontrolü, yoksa 404 |
| `/{city}/eser/{slug}` | `app/[city]/eser/[slug]/page.tsx` | published site; draft URL tahminiyle erişilemez (§13.2) |
| `/{city}/rota` | `app/[city]/rota/page.tsx` | |
| `/{city}/rota/olustur` | `app/[city]/rota/olustur/page.tsx` | |
| `/{city}/rota/{slug}` | `app/[city]/rota/[slug]/page.tsx` | `olustur` slug'ı reddedilir |
| `/{city}/kesfet` | `app/[city]/kesfet/page.tsx` | |
| `/{city}/yemek` | `app/[city]/yemek/page.tsx` | sponsor etiketi zorunlu (§12.9) |
| `/{city}/mola` | `app/[city]/mola/page.tsx` | sponsor etiketi zorunlu |
| `/{city}/koleksiyon` | `app/[city]/koleksiyon/page.tsx` | |
| `/{city}/indir` | `app/[city]/indir/page.tsx` | offline paket; checksum aktivasyon öncesi (§14.3) |
| `/admin`, `/admin/*` | `app/admin/**` | auth+MFA; sitemap'te yok; robots disallow |

**Türetilmiş redirect yüzeyleri (spec §13.8'den; içerik sayfası DEĞİL, seo-multicity sahipliğinde):**
- `/{city}/e/{siteSlug}` → `/{city}/eser/{siteSlug}?src=qr`
- `/eser/{slug}` → `/iznik/eser/{slug}` (legacy)
- `/site/{slug}` → `/iznik/eser/{slug}` (legacy)
- Tüm redirect hedefleri internal allowlist'ten üretilir; query parametresi hedefi
  manipüle edemez; open redirect YASAK (§9.6, §13.8).

---

## 5. API Route Haritası — spec §8.3 / §8.4 ile birebir

### 5.1 Public API (token gerektirmez; yalnız published; hepsi rate limit'li)

| Method | Path | Route handler dosyası | Güvenlik (spec) |
|---|---|---|---|
| GET | `/api/cities` | `app/api/cities/route.ts` | Sadece published |
| GET | `/api/cities/{citySlug}` | `app/api/cities/[citySlug]/route.ts` | published kontrolü |
| GET | `/api/cities/{citySlug}/sites` | `.../sites/route.ts` | published, pagination, bbox validation |
| GET | `/api/cities/{citySlug}/sites/{siteSlug}` | `.../sites/[siteSlug]/route.ts` | published, slug validation |
| GET | `/api/cities/{citySlug}/map-models` | `.../map-models/route.ts` | published, zoom/bbox validation |
| GET | `/api/cities/{citySlug}/routes` | `.../routes/route.ts` | published |
| GET | `/api/cities/{citySlug}/routes/{routeSlug}` | `.../routes/[routeSlug]/route.ts` | published |
| GET | `/api/cities/{citySlug}/places` | `.../places/route.ts` | published, radius validation |
| GET | `/api/cities/{citySlug}/places/{placeSlug}` | `.../places/[placeSlug]/route.ts` | published |
| GET | `/api/recommendations/nearby` | `app/api/recommendations/nearby/route.ts` | sponsor limitleri server-side (§12) |
| POST | `/api/routes/optimize` | `app/api/routes/optimize/route.ts` | input validation, rate limit |
| GET | `/api/search` | `app/api/search/route.ts` | query length limit, injection protection |
| POST | `/api/progress` | `app/api/progress/route.ts` | anonymousId validation, rate limit |
| POST | `/api/analytics/event` | `app/api/analytics/event/route.ts` | schema validation, PII yok |
| GET | `/api/qr/{citySlug}/{siteSlug}` | `app/api/qr/[citySlug]/[siteSlug]/route.ts` | internal redirect only |

### 5.2 Admin API (auth + MFA + RBAC + cityAccess + CSRF; her mutasyon audit log'lu)

| Method | Path | Route handler dosyası | Güvenlik (spec) |
|---|---|---|---|
| GET/POST | `/api/admin/cities` | `app/api/admin/cities/route.ts` | auth + RBAC |
| GET/PATCH/DELETE | `/api/admin/cities/{id}` | `app/api/admin/cities/[id]/route.ts` | auth + city access |
| GET/POST | `/api/admin/sites` | `app/api/admin/sites/route.ts` | auth + RBAC |
| GET/PATCH/DELETE | `/api/admin/sites/{id}` | `app/api/admin/sites/[id]/route.ts` | auth + city access |
| POST | `/api/admin/sites/{id}/models` | `app/api/admin/sites/[id]/models/route.ts` | upload security (§10) |
| POST | `/api/admin/map-models` | `app/api/admin/map-models/route.ts` | upload security |
| POST | `/api/admin/audios` | `app/api/admin/audios/route.ts` | upload security |
| GET/POST | `/api/admin/places` | `app/api/admin/places/route.ts` | auth + RBAC |
| POST | `/api/admin/places/{id}/sponsorships` | `app/api/admin/places/[id]/sponsorships/route.ts` | audit + validation |
| PATCH | `/api/admin/sponsorships/{id}` | `app/api/admin/sponsorships/[id]/route.ts` | audit + date validation |
| GET/POST | `/api/admin/routes` | `app/api/admin/routes/route.ts` | auth + city access |
| PATCH | `/api/admin/routes/{id}` | `app/api/admin/routes/[id]/route.ts` | auth + validation |
| POST | `/api/admin/qr/generate` | `app/api/admin/qr/generate/route.ts` | auth + rate limit |
| GET | `/api/admin/analytics/summary` | `app/api/admin/analytics/summary/route.ts` | read-only role |
| GET | `/api/admin/audit-logs` | `app/api/admin/audit-logs/route.ts` | privileged role |

### 5.3 Türetilmiş endpoint'ler (§8.4'te listelenmez ama §6 tarafından ZORUNLU — açıkça işaretlenir)

| Method | Path | Spec dayanağı |
|---|---|---|
| POST | `/api/admin/auth/login` (+ MFA adımı) | §6.2 admin auth zorunlu, failed-login rate limit |
| POST | `/api/admin/auth/logout` | §6.2 server-side session invalidation |
| POST | `/api/admin/auth/password-reset` | §6.2 tek kullanımlık, kısa ömürlü token |

Bu üç endpoint auth-rbac sahipliğindedir ve §8.4 güvenlik sütunlarındaki tüm
kurallara tabidir. Başka hiçbir endpoint spec dışı eklenemez; gerekiyorsa önce
spec'e işlenir.

### 5.4 API genel kuralları (§8.1–8.2, bağlayıcı)

- Hata formatı: `{ error: { code, message, details } }`; stack trace YASAK.
- `pageSize` ≤ 100; payload boyutu sınırı; `lang` whitelist (tr/en).
- CORS explicit origin listesi; wildcard+credentials YASAK.
- Versiyonlama (`/api/v1`) spec §8.1'de ÖNERİ'dir → bkz. ADR-0007 (v1'de `/api` kalır).

---

## 6. Provider Mimarisi ve Mapbox→MapLibre Stratejisi (§3, §11.1, §15)

**Sözleşme dosyası:** `src/lib/providers/types.ts` (sahip: project-architecture).
10 provider: Map, Routing, Search, Geolocation, Storage, Audio, Share,
Notification, Analytics, PlatformAdapter.

Kurallar:
1. Domain/UI kodu **yalnızca** interface'lere bağımlıdır; `mapbox-gl` import'u
   yalnızca `src/lib/providers/map/mapbox/` adapter'ında olabilir.
2. Doğrudan browser API (geolocation, localStorage, Audio, navigator.share,
   Notification) kullanımı YASAK — hepsi provider arkasında (§15.4).
3. Nötr tipler: `LatLng`, `BBox`, `MapStyleId` vb. provider'dan bağımsızdır;
   Mapbox/MapLibre'ye özgü tip sızması YASAK.
4. Mapbox public token domain-restricted; secret token yalnızca server;
   token rotation env üzerinden (§11.1).
5. MapLibre geçişi: yalnızca yeni `map/maplibre/` adapter'ı + tile/sprite/glyph
   allowlist config'i (§11.1). Domain kodunda değişiklik beklenmez.
6. Composition root (web vs Capacitor provider setini seçen fabrika)
   `map-3d-pwa` sahipliğindedir; runtime platform detection §15.3 kurallarıyla.
7. Service worker yalnızca public statik varlıkları cache'ler; admin/authenticated
   response asla cache'lenmez (§9.8, §14.2).

---

## 7. Veri Modeli — Prisma + PostgreSQL Şema Taslağı (§7)

> **Karar:** PostgreSQL + Prisma (ADR-0002). ORM zorunlu (§20.1 — raw string
> concatenation YASAK). Aşağıdaki taslak şema taslağıdır; migration'lar ayrı
> görevde kontrollü uygulanır (§18.3). `Translations` = `{ [lang in LanguageCode]: string }`
> şeklinde whitelist + sanitize edilmiş JSON.

```prisma
generator client { provider = "prisma-client-js" }
datasource db { provider = "postgresql"; url = env("DATABASE_URL") }

// ---- Enum'lar (§5–§7 whitelister'ının DB karşılığı) ----
enum ModerationStatus  { PENDING QUARANTINED APPROVED REJECTED }
enum MalwareScanStatus { PENDING SCANNING CLEAN INFECTED ERROR }
enum AdminRole { SUPER_ADMIN CONTENT_ADMIN EDITOR TRANSLATOR SPONSOR_MANAGER ANALYST VIEWER }
enum AudioType { AUDIO_GUIDE STORY CHILD INTRO SHORT_INFO }        // §7.7
enum TransportMode { WALKING CAR BIKE }                            // §7.10
enum RestorationStatus { NONE IN_PROGRESS PLANNED COMPLETED }      // §5.4 whitelist

// §7.3 — slug unique, lowercase, URL-safe; supportedLangs whitelist
model City {
  id            String   @id @default(cuid())
  slug          String   @unique
  name          Json                                   // Translations
  country       String
  centerLat     Float
  centerLng     Float
  defaultZoom   Int      @default(15)
  boundingBox   Json                                   // {west,south,east,north} validate
  supportedLangs String[]
  defaultLang   String   @default("tr")
  coverImage    String?                                 // CDN URL allowlist
  themeColor    String?
  published     Boolean  @default(false)
  publishedAt   DateTime?
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  sites Site[] models MapModel3D[] audios Audio[] places Place[]
  routes RouteTemplate[] photoPoints PhotoPoint[] events Event[]
  adminAccess AdminUserCityAccess[]
}

// §7.4 — slug city içinde unique; soft delete (§5.4); translation'lar sanitize
model Site {
  id            String   @id @default(cuid())
  cityId        String
  city          City     @relation(fields: [cityId], references: [id])
  slug          String
  name          Json
  alternativeNames String[]
  category      String                                  // server-side whitelist
  periods       String[]
  shortDescription Json?
  longDescription  Json?
  story            Json?
  childDescription Json?
  lat            Float                                   // WGS84 validate
  lng            Float
  address        String?
  visitDurationMin Int?
  openingHours   Json?
  ticket         Json?
  accessibility  Json?
  restorationStatus RestorationStatus @default(NONE)
  priority       Int      @default(0)
  featured       Boolean  @default(false)
  published      Boolean  @default(false)
  publishedAt    DateTime?
  moderationStatus ModerationStatus @default(PENDING)
  metaTitle      String?
  metaDescription String?                                // sanitize (§7.4)
  coverImage     String?
  gallery        String[]                                // CDN allowlist
  createdBy      String?
  updatedBy      String?
  deletedAt      DateTime?                               // soft delete (ADR-0009)
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
  models SiteModel[] audios Audio[] mapModels MapModel3D[]
  stops RouteStop[] restorationUpdates RestorationUpdate[] events Event[]
  @@unique([cityId, slug])
  @@index([cityId, published])
}

// §7.5 — GLB/GLTF; publish için malwareScanStatus=CLEAN zorunlu
model SiteModel {
  id        String @id @default(cuid())
  siteId    String
  site      Site   @relation(fields: [siteId], references: [id])
  cityId    String
  period    String?
  name      Json
  description Json?
  glbUrl        String                                  // CDN/storage allowlist
  lowGlbUrl     String?
  posterUrl     String                                  // zorunlu (§5.4)
  thumbnail     String?
  fileSizeKB    Int
  polygonCount  Int?
  sourceName     String?
  sourceUrl      String?                                // metadata; server-side fetch YASAK (§9.7)
  licenseType    String?
  published      Boolean @default(false)
  publishedAt    DateTime?
  moderationStatus ModerationStatus @default(PENDING)
  malwareScanStatus MalwareScanStatus @default(PENDING)
  malwareScanAt     DateTime?
  fileChecksum      String?                             // SHA-256
  createdBy String? updatedBy String?
  createdAt  DateTime @default(now()) updatedAt DateTime @updatedAt
  @@index([siteId, published])
}

// §7.6 — şehir genelinde bağımsız 3D modeller
model MapModel3D {
  id        String @id @default(cuid())
  cityId    String
  city      City   @relation(fields: [cityId], references: [id])
  siteId    String?
  site      Site?  @relation(fields: [siteId], references: [id])
  name      Json
  description Json?
  category  String
  lat Float lng Float
  rotationX Float @default(0) rotationY Float @default(0) rotationZ Float @default(0)
  scale     Float @default(1)
  altitudeOffset Float @default(0)
  minZoom   Int @default(12) maxZoom Int @default(20)
  glbUrl String lowGlbUrl String? posterUrl String thumbnail String?
  sourceName String? sourceUrl String? licenseType String?
  published Boolean @default(false) publishedAt DateTime?
  moderationStatus ModerationStatus @default(PENDING)
  malwareScanStatus MalwareScanStatus @default(PENDING)
  malwareScanAt DateTime? fileChecksum String?
  createdBy String? updatedBy String?
  createdAt DateTime @default(now()) updatedAt DateTime @updatedAt
  @@index([cityId, published])
}

// §7.7 — lang whitelist; type whitelist; transcript sanitize
model Audio {
  id        String @id @default(cuid())
  cityId    String?
  city      City?  @relation(fields: [cityId], references: [id])
  siteId    String?
  site      Site?  @relation(fields: [siteId], references: [id])
  lang      String                                  // whitelist: tr|en
  type      AudioType
  title     Json
  url       String                                  // public CDN
  durationSec Int
  transcript Json?
  sourceName String? sourceUrl String? licenseType String?
  isPrimary Boolean @default(false)
  published Boolean @default(false) publishedAt DateTime?
  moderationStatus ModerationStatus @default(PENDING)
  malwareScanStatus MalwareScanStatus @default(PENDING)
  malwareScanAt DateTime? fileChecksum String?
  createdBy String? updatedBy String?
  createdAt DateTime @default(now()) updatedAt DateTime @updatedAt
  @@index([cityId, lang, published]) @@index([siteId])
}

// §7.8 — URL alanları yalnızca http/https; phone normalize
model Place {
  id     String @id(cuid) @id @default(cuid())
  cityId String
  city   City   @relation(fields: [cityId], references: [id])
  slug   String
  name   Json
  category String                               // §12.2 whitelist
  tags   String[]
  description Json?
  lat Float lng Float
  address String? phone String?
  website String? menuUrl String? instagram String?   // scheme whitelist (§9.5)
  priceLevel String?
  openingHours Json?
  images String[]
  accessibility Json?
  familyFriendly Boolean @default(false) outdoor Boolean @default(false)
  indoor Boolean @default(false) toilet Boolean @default(false) parking Boolean @default(false)
  published Boolean @default(false) publishedAt DateTime?
  moderationStatus ModerationStatus @default(PENDING)
  createdBy String? updatedBy String?
  createdAt DateTime @default(now()) updatedAt DateTime @updatedAt
  sponsorships Sponsorship[] stops RouteStop[]
  @@unique([cityId, slug]) @@index([cityId, published, category])
}

// §7.9 — boost server-side; priority/radius bounded (CHECK constraint migration'da)
model Sponsorship {
  id        String @id @default(cuid())
  placeId   String
  place     Place  @relation(fields: [placeId], references: [id])
  campaign  Json?
  active    Boolean @default(true)
  startDate DateTime
  endDate   DateTime
  priority  Int @default(0)                       // bounded: 0..10 (CHECK)
  radiusMeters Int @default(800)                  // bounded: >0, <=5000 (CHECK)
  label     Json                                  // boş olamaz (§7.9)
  createdBy String? updatedBy String?
  createdAt DateTime @default(now()) updatedAt DateTime @updatedAt
  @@index([placeId, active, startDate, endDate])
}

// §7.10
model RouteTemplate {
  id        String @id @default(cuid())
  cityId    String
  city      City   @relation(fields: [cityId], references: [id])
  slug      String
  name      Json
  description Json?                               // published rota için zorunlu (§5.4)
  theme     String?
  transport TransportMode @default(WALKING)
  durationMin Int?
  difficulty String?
  accessible Boolean @default(false)
  featured  Boolean @default(false)
  published Boolean @default(false) publishedAt DateTime?
  geometry  Json?
  createdBy String? updatedBy String?
  createdAt DateTime @default(now()) updatedAt DateTime @updatedAt
  stops RouteStop[]
  @@unique([cityId, slug])
}

model RouteStop {
  id        String @id @default(cuid())
  routeId   String
  route     RouteTemplate @relation(fields: [routeId], references: [id])
  siteId    String?
  placeId   String?
  photoPointId String?
  order     Int
  visitTimeMin Int?
  note      Json?
  site      Site?       @relation(fields: [siteId], references: [id])
  place     Place?      @relation(fields: [placeId], references: [id])
  photoPoint PhotoPoint? @relation(fields: [photoPointId], references: [id])
  @@unique([routeId, order])   // tüm duraklar aynı cityId'de — app-level + CHECK
}

// §5.4 Fotoğraf Noktaları
model PhotoPoint {
  id String @id @default(cuid())
  cityId String city City @relation(fields: [cityId], references: [id])
  name Json description Json?
  lat Float lng Float
  exampleImage String                              // güvenli upload hattından
  bestTime String? bestAngle String?               // sanitize
  published Boolean @default(false) publishedAt DateTime?
  createdBy String? updatedBy String?
  createdAt DateTime @default(now()) updatedAt DateTime @updatedAt
  stops RouteStop[]
}

// §5.4 Etkinlikler — URL yalnızca http/https
model Event {
  id String @id @default(cuid())
  cityId String city City @relation(fields: [cityId], references: [id])
  siteId String? site Site? @relation(fields: [siteId], references: [id])
  name Json description Json?
  startDate DateTime endDate DateTime
  url String?
  published Boolean @default(false) publishedAt DateTime?
  createdBy String? updatedBy String?
  createdAt DateTime @default(now()) updatedAt DateTime @updatedAt
}

// §5.4 Restorasyon — APPEND-ONLY (update/delete yok)
model RestorationUpdate {
  id String @id @default(cuid())
  siteId String site Site @relation(fields: [siteId], references: [id])
  status RestorationStatus
  note Json?
  beforeImage String? afterImage String?
  effectiveDate DateTime
  createdBy String?
  createdAt DateTime @default(now())
  @@index([siteId, effectiveDate])
}

model Badge {
  id String @id @default(cuid())
  code String @unique
  name Json description Json? criteria Json
  iconUrl String?
  published Boolean @default(false)
  createdAt DateTime @default(now()) updatedAt DateTime @updatedAt
  awards UserBadge[]
}

// §7.11 — anonymousId UUID; konum saklanmaz; PII yok
model UserProgress {
  id String @id @default(cuid())
  anonymousId String                              // UUID validate
  cityId String? siteId String?
  visited Boolean @default(false)
  visitedAt DateTime?
  source String?
  favorites Json? settings Json?                  // validate (§7.11)
  createdAt DateTime @default(now()) updatedAt DateTime @updatedAt
  @@index([anonymousId])
}

model UserBadge {
  id String @id @default(cuid())
  anonymousId String
  badgeId String badge Badge @relation(fields: [badgeId], references: [id])
  earnedAt DateTime @default(now())
  @@unique([anonymousId, badgeId])
}

// §7.12 — mfaSecret ENCRYPTED AT REST (server-only); cityAccess server-side enforce
model AdminUser {
  id String @id @default(cuid())
  email String @unique
  name String
  passwordHash String                             // Argon2id
  role AdminRole
  isActive Boolean @default(true)
  mfaEnabled Boolean @default(false)
  mfaEnforced Boolean @default(false)
  mfaSecretEncrypted String?                      // TOTP_SECRET_ENCRYPTION_KEY ile
  lastTotpCodeHash String?
  lastTotpTimeStep Int?                           // monotonic replay boundary
  lastTotpUsedAt DateTime?
  lastLoginAt DateTime?
  cityAccess AdminUserCityAccess[]
  sessions AdminSession[]
  createdAt DateTime @default(now()) updatedAt DateTime @updatedAt
}

model AdminUserCityAccess {
  adminUserId String
  adminUser AdminUser @relation(fields: [adminUserId], references: [id])
  cityId String
  city City @relation(fields: [cityId], references: [id])
  @@id([adminUserId, cityId])
}

// TÜRETİLMİŞ (§6.2 server-side invalidation için zorunlu): DB-backed session
model AdminSession {
  id String @id @default(cuid())
  adminUserId String
  adminUser AdminUser @relation(fields: [adminUserId], references: [id])
  tokenHash String @unique                         // token plaintext saklanmaz
  idleExpiresAt DateTime                          // 30 dk
  absoluteExpiresAt DateTime                      // 8 saat
  revokedAt DateTime?
  ipAddress String? userAgent String?
  createdAt DateTime @default(now())
}

// §7.12 — APPEND-ONLY; DB kullanıcısına bu tablo için UPDATE/DELETE grant'i YOK
model AuditLog {
  id String @id @default(cuid())
  actorId String?
  action String
  entityType String entityId String? cityId String?
  beforeData Json? afterData Json?                // özet; secret/PII YASAK
  ipAddress String? userAgent String? requestId String?
  result String                                   // success|failure
  createdAt DateTime @default(now())
  @@index([entityType, entityId]) @@index([actorId, createdAt]) @@index([cityId])
}
```

**Şema notları:**
- `RouteStop` bloğundaki ilk `siteId` satırındaki tekrar düzeltme notu: yalnızca
  alttaki ilişki tanımları geçerlidir; implementasyon sırasında temizlenecek.
- `category`, `periods`, `theme`, `difficulty` değerleri **string + server-side
  whitelist** olarak bırakıldı — spec enum listesi vermez; değer seti icat
  EDİLMEDİ, içerik ekibiyle netleştirilip whitelist'e bağlanacak.
- CHECK kısıtları (priority/radius bound'ları, sponsorship tarih tutarlılığı)
  migration SQL'inde eklenir (Prisma natively desteklemez).

---

## 8. Environment ve Secrets Düzeni (§18.1–18.2)

`.env.local` örnek anahtar listesi (DEĞERLER YOK — asla commit edilmez):

```bash
# ---- YALNIZCA SERVER (client bundle'a girmesi YASAK) ----
DATABASE_URL=                  # PostgreSQL, least-priv user
DIRECT_DATABASE_URL=           # yalnızca migration (ayrı yetkili user)
DATABASE_APP_ROLE=app_runtime  # server-only role contract; non-owner/non-superuser
SESSION_SECRET=                # session cookie imzası
CSRF_SECRET=                   # admin CSRF token
TOTP_SECRET_ENCRYPTION_KEY=    # AdminUser.mfaSecretEncrypted anahtarı
MAPBOX_SECRET_TOKEN=           # yalnızca server-side Mapbox işlemleri
S3_ENDPOINT= S3_REGION=
S3_BUCKET_PUBLIC= S3_BUCKET_QUARANTINE=     # ayrık bucket'lar (§18.4)
S3_ACCESS_KEY_ID= S3_SECRET_ACCESS_KEY=
MALWARE_SCAN_ENDPOINT= MALWARE_SCAN_API_KEY=
MALWARE_SCAN_ALLOWED_HOSTS=                  # exact host allowlist; boşsa fail-closed
# Deployment egress'i yalnız scanner hostlarına açılmalı (DNS rebinding savunması)
RATE_LIMIT_TRUST_PROXY=        # proxy arkasında X-Forwarded-For güveni
ADMIN_SESSION_IDLE_MINUTES=    # 30
ADMIN_SESSION_ABSOLUTE_HOURS=  # 8

# ---- PUBLIC (NEXT_PUBLIC_ → client'a açık; secret DEĞİL) ----
NEXT_PUBLIC_SITE_URL=                      # trusted canonical host (§13.3)
NEXT_PUBLIC_MAPBOX_PUBLIC_TOKEN=           # domain-restricted (§11.1)
NEXT_PUBLIC_CDN_BASE_URL=
NEXT_PUBLIC_DEFAULT_CITY_SLUG=             # iznik
NEXT_PUBLIC_SUPPORTED_LANGS=               # tr,en
```

Kurallar: production secrets yalnızca secret manager/güvenli env (§18.1);
development'ta production verisi kullanılmaz (§18.2); production'da debug/verbose
kapalı; secret rotation prosedürü infra-deployment-security sahipliğinde.

### Database role modeli ve AuditLog append-only enforcement

- `DIRECT_DATABASE_URL`, migration/direct owner rolüne aittir; yalnızca kontrollü
  migration işlemleri için kullanılır.
- Uygulama `DATABASE_URL` ile `DATABASE_APP_ROLE=app_runtime` olan, owner ve
  superuser olmayan ayrı bir login rolüyle çalışır. Bu rol deploy öncesi DB
  yöneticisi tarafından provision edilir; migration SQL credential üretmez.
- AuditLog için `app_runtime` yalnızca `INSERT, SELECT` alır; `UPDATE`, `DELETE`
  ve `TRUNCATE` almaz. `writeAuditLog` create ve audit UI read/count işlemleri
  bu grant yüzeyiyle sınırlıdır.
- PostgreSQL owner/superuser grant'leri bypass edebildiğinden DB owner'ın
  UPDATE/DELETE riski tamamen revoke ile ortadan kalkmaz. Runtime rolünü owner
  yapmamak bu riski azaltır; migration owner erişimi break-glass olarak kalır.

---

## 9. Çok Şehir Hazırlığı (§13)

- **URL:** her şey `/{citySlug}/...` altında; `/` → `/iznik`.
- **API:** tüm kaynak yolları `/api/cities/{citySlug}/...` ile scoping'li.
- **Veri:** her içerik entity'si `cityId` FK ile scoping'li; unique kısıtlar
  `([cityId, slug])` kompozit.
- **RBAC:** `AdminUserCityAccess` server-side enforce (§6.3).
- **SEO:** canonical/hreflang/sitemap city bazlı; sitemap yalnız published.
- **Offline paketler:** cityId bazlı (§14.3).
- v1'de tek şehir (iznik) verisi olsa da hiçbir sorgu "tek şehir varsayımına"
  güvenmez; citySlug zorunlu parametredir.

---

## 10. Uygulama Sırası (§24) ve Bağımlılık Düzeni

Aynı sıra, sahiplikle:

1. auth-rbac temeli (Argon2id, session, TOTP MFA, requireRole, cityAccess)
2. Admin route koruması + API authorization (middleware ilk katman; asıl kontrol handler'da)
3. audit-logging (`writeAuditLog` + AdminSession/AuditLog tabloları)
4. api-security (validation, safeError, rateLimit, withApiHandler)
5. Public API published filtreleri
6. Security headers + HTTPS (infra-deployment-security)
7. Rate limiting prod config
8. upload-media-security hattı (quarantine→scan→onay→publish)
9. Storage/CDN ayrımı
10. sponsor-ranking server-side enforcement
11. PWA/service worker cache güvenliği (map-3d-pwa)
12. Offline paket bütünlüğü
13. Analytics privacy
14. Native abstraction kuralları (provider'lar zaten §6'da hazır)
15. Security testleri + CI (testing-ci-security, supply-chain-security)

**Paralelleştirme yasağı:** 1–4 birbirine bağlı temel değişikliklerdir; sırayla yapılır.

---

## 11. Doğrulama Planı (blueprint kabul kriterleri)

| Kabul kriteri | Doğrulama |
|---|---|
| Route listesi §9.2 ile birebir | §4 tablosunun spec §9.2 satırlarıyla diff'i |
| API listesi §8.3/§8.4 ile birebir | §5 tablolarının spec tablolarıyla diff'i |
| 10 provider interface derlenebilir | `tsc --noEmit src/lib/providers/types.ts` |
| Prisma taslağı §7 entity + güvenlik alanları | §7.1–7.12 alan kontrol listesiyle eşleme |
| Trust boundary + kanonik konumlar açık | §1 ve §2 |

Uygulama aşamasında her modül AGENTS.md Definition of Done + spec §21/§22
checklist'leriyle doğrulanır; release öncesi §23 kapısı uygulanır.
