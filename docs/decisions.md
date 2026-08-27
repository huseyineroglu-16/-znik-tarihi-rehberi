# Mimari Karar Kayıtları (ADR)

Format: kısa, spec referanslı. Durum değişikliği project-architecture onayıyla.

| ADR | Karar | Durum |
|---|---|---|
| ADR-0001 | Next.js App Router + TypeScript | Kabul |
| ADR-0002 | PostgreSQL + Prisma ORM | Kabul |
| ADR-0003 | HttpOnly cookie session + Argon2id + TOTP MFA | Kabul |
| ADR-0004 | Katmanlı, config-driven rate limiting | Kabul |
| ADR-0005 | i18n whitelist: tr/en başlangıç | Kabul |
| ADR-0006 | Ports & Adapters provider mimarisi | Kabul |
| ADR-0007 | API yolları `/api` (spec birebir); versiyonlama ertelendi | Kabul |
| ADR-0008 | Medya hattı: quarantine → doğrula → tara → onayla → yayınla | Kabul |
| ADR-0009 | Site silme: soft delete + audit | Kabul |
| ADR-0010 | Rota koordinatlarının Mapbox Directions'a anlık iletimi (§16.2 sapması) | Kabul |

## ADR-0001 — Next.js App Router + TypeScript
Spec §9 App Router ve server component tercihini bağlıyor. Server component'ler
default; client component'e secret verilmez. Alternatif (Pages Router) spec'e aykırı.

## ADR-0002 — PostgreSQL + Prisma
- **Karar:** PostgreSQL + Prisma. **Alternatifler:** Drizzle (daha genç ekosistem),
  raw SQL (spec §20.1'de parameterized zorunluğu riskli elle).
- **Gerekçe:** Parameterized query default'u (§20.1), kontrollü migration (§18.3),
  kompozit unique kısıtlar (`[cityId, slug]`) ve Json alanlar için olgun destek.
- **Risk/rollback:** Prisma vendor riski kabul edilebilir; migration'lar düz SQL
  üretir → geri dönüş mümkün.

## ADR-0003 — Admin auth: HttpOnly cookie session + Argon2id + TOTP MFA
- Server-side DB-backed session (`AdminSession`, tokenHash saklanır) → anında
  revoke (§6.2 "pasifleştirilen admin session kaybeder"), logout invalidation.
- JWT seçilmedi: refresh rotation + revoke karmaşıklığı; cookie session spec'in
  HttpOnly tercihini (§6.2) birebir karşılar. Idle 30 dk / absolute 8 saat.
- Parola: Argon2id, min 12 karakter. MFA: TOTP (privileged roller zorunlu).
- localStorage'da token YASAK.

## ADR-0004 — Rate limiting
- **Karar:** Uygulama katmanında kanonik `rateLimit` primitifi (api-security sahibi),
  config-driven limitler; reverse proxy/API gateway katmanı ikinci savunma (§18.5).
- Boyutlandırma: public read IP bazlı; search sıkı; progress/analytics
  anonymousId+IP; admin login çok sıkı; upload user+IP; QR redirect abuse-limit.
- 429 + Retry-After + generic message (§8.5). Fail-closed: limit servisi hata
  verirse istek reddedilir.

## ADR-0005 — i18n whitelist: tr/en
`LanguageCode = 'tr' | 'en'` tek kanonik union (providers/types.ts + lib/i18n).
Translation alanları Json; yazmada whitelist + sanitize, okumada whitelist.
Yeni dil = whitelist genişletme + i18n-content-security onayı; spec dışı dil
kabulü 400.

## ADR-0006 — Ports & Adapters
10 provider kontratı tek dosyada (providers/types.ts, project-architecture sahibi).
Mapbox ilk adapter; MapLibre geçişi yalnızca yeni adapter + tile/sprite/glyph
allowlist'i (§11.1). Domain kodunda provider tipi sızması code-review BLOCK.

## ADR-0007 — API yolları ve versiyonlama
Spec §8.3/§8.4 yolları `/api` altında bağlayıcıdır; blueprint bunlarla birebir
eşleşir (kabul kriteri). `/api/v1` versiyonlama spec §8.1'de ÖNERİ'dir → v1'de
uygulanmaz, ikinci şehir/native öncesi değerlendirilir. Header-based
`Accept-Version` alternatifi açık seçenek olarak tutulur.

## ADR-0008 — Medya hattı
quarantine bucket → tür/MIME/magic-byte/boyut/limit doğrulama → malware scan →
admin onay (publish gate) → public CDN. `malwareScanStatus=CLEAN` olmadan
`published=true` olamaz (§10.4, §7.5). Tüm adımlar audit log'lu. Geri alınamaz
yayın, CDN purge + checksum kaydıyla izlenir.

## ADR-0009 — Site silme: soft delete
Spec §5.4 "soft delete VEYA audit'li delete" der; soft delete + audit seçildi
(integrity referansları: RouteStop, RestorationUpdate). `deletedAt` set edilir;
tüm public sorgular `deletedAt IS NULL AND published=true` filtresi kullanır.

## ADR-0010 — Rota koordinatları Mapbox Directions'a anlık iletilir
/ POST /api/routes/optimize gerçek yol geometrisi için koordinatlar
anlık olarak Mapbox Directions'a iletilir (bilinçli §16.2 sapması).
Kısıtlar: kimlik YOK, saklanmaz (DB/log/analytics yok), yalnızca rota
amacı, server-aracı. Sessiz düz çizgi (local) fallback YASAK → 502
ROUTING_UNAVAILABLE / 503 ROUTING_NOT_CONFIGURED. Tam metin:
docs/adr/ADR-0010-mapbox-directions-coordinate-transfer.md
