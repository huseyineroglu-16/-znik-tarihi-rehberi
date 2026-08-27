# ADR-0010 — Koordinatların Mapbox Directions'a anlık iletilmesi (§16.2 bilinçli sapması)

- **Durum:** Kabul (görev T4; backend-api uygulaması)
- **Tarih:** 2026-08-26
- **İlgili spec:** §8.3 (POST /api/routes/optimize), §15.2 (RoutingProvider
  kontratı), §16.2 (Lokasyon Verisi), §16.1 (Veri Minimizasyonu)
- **İlgili kod:** `src/app/api/routes/optimize/route.ts`,
  `src/lib/providers/routing/mapbox-directions.ts`,
  `src/lib/providers/routing/local.ts`, `src/lib/routing/optimize.ts`

## Bağlam

`/api/routes/optimize` ilk aşamada yalnızca yerel NN+2-opt çekirdeğiyle
çalışıyordu: mesafe/süre Haversine düz çizgi yaklaşımıydı, koordinatlar
hiçbir üçüncü tarafa iletilmiyordu. Gerçek yol rotası (yol ağı geometrisi)
gereksinimi (T4) ile `MapboxDirectionsRoutingProvider` adapter'ı (T3) aynı
RoutingProvider kontratı arkasına bağlandı. Directions API'si koordinat
almadan çalışamaz; bu ADR bu iletimin koşullarını bağlar.

## Karar

`ROUTING_PROVIDER=mapbox-directions` (default) seçiliyken optimize
isteğinin koordinatları (waypoint'ler: start + sıralı duraklar + end)
**anlık olarak** Mapbox Directions v5 API'sine iletilir. Bu, §16.2'nin
"konum yalnızca harita, nearby öneri ve rota için kullanılır" ilkesinin
bilinçli ve açık bir yorumudur — iletim yalnızca **rota amacıyladır**.

## Kısıtlar (bağlayıcı)

1. **Kimlik YOK:** İstek kullanıcı kimliği, anonymousId, IP veya cookie
   taşımaz; yalnızca koordinatlar + `access_token` (sunucu secret'i) +
   sabit parametreler gönderilir.
2. **Saklanmaz:** Koordinatlar sunucuda DB'ye, log'a veya analytics'e
   YAZILMAZ; istek-yanıt süresi dışında bellekte tutulmaz. Directions
   adapter'ı hiçbir şey loglamaz; hata mesajları generic'tir (koordinat,
   URL, token içermez).
3. **Yalnızca rota amacı:** Koordinatlar Directions URL'i dışında hiçbir
   yere kopyalanmaz/işlenmez; yanıt yalnızca geometri + mesafe/süre olarak
   istemciye döner.
4. **Sunucu-aracı:** İstemci doğrudan Directions'a bağlanmaz; iletim
   yalnızca server-side adapter üzerinden olur (`MAPBOX_SECRET_TOKEN`
   client'a sızmaz). Sabit host (SSRF yüzeyi kapalı), timeout (default
   8000 ms, AbortController), ağ hatasında tam 1 retry, HTTP hatasında
   retry yok.
5. **Yanıt boyutu:** Toplam geometri noktası üst sınırı (5000) aşılırsa
   tek kanonik basitleştirici (Douglas-Peucker ~2 m + uniform thinning)
   uygulanır.

## Fallback politikası

**Sessiz düz çizgi fallback YASAKTIR.** Directions kullanılamıyorsa
istek gizlice yerel sağlayıcıya (approximate) düşürülmez; hata açık
iletilir:

- timeout / upstream hatası / no-route / geçersiz yanıt → **502
  `ROUTING_UNAVAILABLE`** (güvenli zarf, generic mesaj),
- `MAPBOX_SECRET_TOKEN` yok → **503 `ROUTING_NOT_CONFIGURED`**.

Neden: gizli fallback, kullanıcıya "gerçek yol rotası" aldığını
sandırırken yaklaşık düz çizgi gösterir (doğruluk yanılgısı) ve hata
sinyalini ops'tan gizler. Açık hata istemcinin fallback kararı vermesini
sağlar.

## Alternatifler

- **Yalnızca yerel yaklaşık rota:** gerçek yol geometrisi gereksinimini
  karşılamaz (reddedildi).
- **İstemci tarafı Directions çağrısı (public token):** token'da kota/
  kötüye kullanım riski + koordinat akışının sunucu kontrolünden çıkması
  (reddedildi).
- **Self-hosted OSRM:** v1 altyapı/yük devri maliyeti (ertelendi; provider
  kontratı sayesinde ileride eklenebilir).

## Risk / rollback

Mapbox'a koordinat iletimi üçüncü taraf veri işleme riskidir; kısıtlar
(minimizasyon + kimliksizlik + saklamama) KVKK veri minimizasyonu
(§16.1) ile uyumlu tutulur. Geri alma: `ROUTING_PROVIDER=local`
yapılandırması — kod değişikliği gerekmez, `approximate: true` ile
istemciye açıkça işaretlenir.
