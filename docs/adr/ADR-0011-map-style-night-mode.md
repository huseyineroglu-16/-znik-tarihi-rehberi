# ADR-0011 — Harita Stili Gece Modu (Night) + Stil Değiştirici

- **Durum:** Önerilen
- **Tarih:** 2026-09-02
- **İlgili spec:** §11.1 (Harita Provider Güvenliği), §15.2 (Provider Soyutlaması)
- **İlgili kod:**
  - `src/lib/providers/types.ts` — `MapStyleId` tipi, `MapHandle` kontratı
  - `src/lib/providers/map/mapbox/mapbox-adapter.ts` — `STYLE_URLS`, `setStyle`
  - `src/components/map/MapView.tsx` — UI toggle + state management
  - `src/lib/security/csp.ts` — değişiklik yok (sadece onay)
- **Sahipik:** `project-architecture` (tip kontratı, `MapHandle` değişikliği), `map-3d-pwa` (adapter implementasyonu + UI)

---

## Bağlam

Kullanıcı haritaya gece modu (night mode) eklemek istiyor. Mevcut `MapStyleId` tipi
`'standard' | 'satellite' | 'historical'` üçlüsünü desteklemekte; `'historical'`
ise henüz özel bir stil olmadığı için `standard` URL'ine düşmektedir (fallback).

**Mevcut eksiklikler:**

1. `MapStyleId` tipinde `'night'` bulunmuyor.
2. `MapHandle` kontratında `setStyle()` metodu yok — stil değişikliği bugün haritayı
   yeniden kurmayı gerektiriyor (performans ve state kaybı).
3. `MapView` bileşeninde kullanıcının stil seçmesi için hiçbir UI yok.
4. Mapbox adapter `STYLE_URLS` kaydında karanlık stil URL'si yok.

## Kararlar

### Karar 1: `MapStyleId` tipine `'night'` eklenmesi (boundary değişikliği)

`src/lib/providers/types.ts` satır 42'deki union tip şu şekilde değişir:

```ts
export type MapStyleId = 'standard' | 'satellite' | 'historical' | 'night';
```

**Gerekçe:** `'night'` mevcut üç stille aynı kategoridedir — harita görünüm stilini
belirler, yeni bir provider yeteneği veya trust boundary değişikliği getirmez.
Bu bir **boundary değişikliği**dir çünkü `MapStyleId` tüm adapter'ların (Mapbox,
ileride MapLibre) uygulaması gereken bir kontrattır. `project-architecture`
sahipliğindedir; değişiklik tek noktada yapılır, tüm adapter'lar uyum sağlar.

**MapLibre portability:** MapLibre tarafında `'night'` stili varsayılan dark
style (`https://demotiles.maplibre.org/style.json` yerine dark variant veya
provider seçimi) ile eşlenir. Kontrat değişmez; her adapter kendi URL eşlemesini
yapar.

**`historical`'in korunması:** `historical`, ileride custom bir şehir stili
için ayrılmıştır. `night` bununla çakışmaz — farklı görsel amaç.

### Karar 2: `MapHandle` kontratına `setStyle()` metodu eklenmesi

`src/lib/providers/types.ts` `MapHandle` interface'ine aşağıdaki metot eklenir:

```ts
export interface MapHandle {
  // … mevcut metotlar …
  /**
   * Harita stilini çalışma zamanında değiştirir (haritayı yeniden kurmaz).
   * Adapter, mapbox-gl `map.setStyle(url, {diff: false})` ile uygular —
   * mevcut marker/layer/source korunur.
   *
   * GÜVENLiK (spec §11.1, §9.4):
   *  - Stil URL'si yalnızca SABİT STYLE_URLS kaydından lookup edilir;
   *    dış girdi/styleId dışı parametre ALMAZ.
   *  - Rastgele URL/style string'i kabul EDİLMEZ (fail-closed).
   *  - CSP `api.mapbox.com` connect-src'i tüm `mapbox://styles/…` stilleri
   *    için yeterlidir — ek CSP izni GEREKMEZ.
   *
   * MapLibre portability: Maplibre `map.setStyle(url)` ile birebir eşlenir.
   *
   * Adaptör:
   *  - Bilinmeyen `styleId` → no-op (fail-safe; exception atmaz).
   *  - `style.load` event'i beklenir, sonrası adapter yeniden render akışı
   *    (varsa) tetiklenir.
   *  - `diff: false` ile yalnızca stil değişir; marker/layer idempotent kalır.
   */
  setStyle(styleId: MapStyleId): void;
}
```

**Gerekçe:** stil değişikliği için haritayı yeniden kurmak (`destroy()` + `createMap`)
performans maliyetlidir (tüm tile'lar, marker'lar, modeller, layer'lar yeniden
yüklenir). `map.setStyle(url, {diff: false})` mevcut state'i korur. Gelecekteki
kullanıcı tercihi (karanlık tema eşlemesi) da aynı metodu kullanabilir.

**Alternatif:** props tabanlı `styleId` değişimi + harita yeniden kurma —
`destroy`/`createMap` akışı marker'ları, modelleri, rotaları, konumu yeniden
uygulamayı gerektirir. v1'de marker sayısı düşükken çalışır, ancak geçiş
anında görsel kesinti yaratır. Reddedildi.

### Karar 3: Mapbox adapter `STYLE_URLS` + `setStyle` implementasyonu

**`STYLE_URLS` güncellemesi** (`src/lib/providers/map/mapbox/mapbox-adapter.ts`):

```ts
const STYLE_URLS: Record<MapStyleId, string> = {
  standard: 'mapbox://styles/mapbox/standard',
  satellite: 'mapbox://styles/mapbox/satellite-streets-v12',
  historical: 'mapbox://styles/mapbox/standard',   // fallback (henüz özel stil yok)
  night: 'mapbox://styles/mapbox/dark-v11',        // YENİ
};
```

**`setStyle()` implementasyonu** (adapter döndürdüğü `MapHandle` objesine):

```ts
setStyle(styleId: MapStyleId): void {
  assertAlive();
  const url = STYLE_URLS[styleId];
  if (!url) return;                       // bilinmeyen stil → no-op (fail-safe)
  if (lastStyleId === styleId) return;   // gereksiz değişim yok (dedup)
  map.setStyle(url);                      // varsayılan diff:true — Mapbox sadece değişen tile/layer yeniden yükler
  lastStyleId = styleId;
}
```

**Stil değişimi sonrası state koruması:**
- `diff:true` (varsayılan) Mapbox'ın diff algoritmasını kullanır: yalnızca değişen tile'ları,
  glyph'leri ve sprite'ları yeniden yükler.
- Mevcut marker'lar (`MapboxMarker` sınıfı DOM düğümleri olarak) korunur.
- Route layer'ları GeoJSON source + line layer olarak eklenmiştir; Mapbox diff algoritması
  source/layer referanslarını korur.
- Model rozetleri ve user location marker (`MapboxMarker` sınıfı ile) korunur.
- NOT: `{diff: false}` DENENDİ ancak tüm layer'ları sıfırladığı ve "içerik görüntülenemiyor"
  (blank tiles) hatasına yol açtığı için KALDIRILDI. Varsayılan diff davranışı hem performans
  hem state koruması açısından daha güvenilirdir.

### Karar 4: UI Toggle — Dropdown Menü Olarak

**Konum:** Stil butonu harita canvas overlay'inde değil, **sağ üst köşedeki `CityQuickActions` navigasyonunda**, İndir butonunun hemen altında konumlanır.

**Davranış:** Butona tıklandığında 3 seçenekli bir **dropdown menü** açılır:
- 🗺️ Gündüz (`standard`)
- 🛰️ Uydu (`satellite`)
- 🌙 Gece (`night`)

Seçeneklerden biri tıklandığında stil uygulanır ve menü kapanır. Dışarı tıklandığında menü kapanır.

**Menzil tasarım:** Menü sağ üstten aşağıya doğru açılır, cam efektli (`backdrop-filter: blur`), gölgeli ve yumuşak açılış animasyonlu.

**İletişim modeli (`style-store.ts`):**
- `MapView` mount olduğunda `registerSetStyle(handle.setStyle)` ile handle.setStyle fonksiyonunu store'a kaydeder; unmount'ta `null` göndererek temizler.
- `CityQuickActions` butonuna tıklandığında `setStyle(styleId)` çağırır: store mevcut stili günceller ve kayıtlı action fonksiyonunu tetikler.
- `getCurrentStyle()` ile buton ve menü aktif stili gösterir.

**Güvenlik:** Stil seçimi yalnızca sabit `STYLE_OPTIONS` dizisindeki 3 `MapStyleId` değeri ile sınırlıdır. Kullanıcı girdisi kabul edilmez (fail-safe).

**i18n:** Buton ve menü seçenekleri tr/en dil desteğine sahiptir:
- Buton: tr="Stil" / en="Style"
- Gündüz / Day, Uydu / Satellite, Gece / Night

**Conditional rendering:** Buton her zaman görünür (recenter butonundan farklı
olarak kullanıcı konumuna bağımlı değildir).

**Alternatif değerlendirmesi:** Sağ üst köşe (compass butonu yanı) düşünüldü;
ancak:
- Compass butonu sabit bir işlev (kuzeye dön) sunar; stil değiştirme görsel
  bir tercihtir, navigasyon kontrolü değildir.
- Recenter butonu ile aynı bölge, kullanıcının harita alt kontrollerini
  tek bir alanda bulmasını sağlar.
- Karar: recenter butonu yanı.

### Karar 5: CSP değişikliği gerekmez

Mevcut CSP `connect-src` direktifi `https://api.mapbox.com` ve
`https://events.mapbox.com` host'larını içerir. Tüm `mapbox://styles/…`
stil URL'leri (standard, satellite, dark-v11 dahil) Mapbox API'si üzerinden
tile/style yükler ve hep aynı `api.mapbox.com` domain'ini kullanır.

- `dark-v11` için ek bir CSP izni gerekmez.
- Tile, glyph, sprite yüklemeleri aynı domain üzerinden yapılır.
- `src/lib/security/csp.ts`'de hiçbir değişiklik yapılmaz.

**Doğrulama:** Mevcut `connect-src` içinde `api.mapbox.com` varken dark style
yüklenebilir. Production'da manuel test ile doğrulanacaktır.

## Uygulama Sırası (Güncellendi)

1. **`project-architecture`**: `src/lib/providers/types.ts` — `MapStyleId` + `MapHandle.setStyle()`
2. **`map-3d-pwa`**: `src/lib/providers/map/mapbox/mapbox-adapter.ts` —
   `STYLE_URLS` + `setStyle` implementasyonu (diff:false kaldırıldı — stabil olmayan layer koruması sebebiyle varsayılan `diff:true` kullanılır)
3. **`map-3d-pwa/public-web`**: `src/lib/map/style-store.ts` — shared store (MapView ↔ CityQuickActions)
4. **`public-web`**: `src/components/CityQuickActions.tsx` — dropdown menü UI
5. **`public-web`**: CSS — dropdown menü stilleri (`.city-style-dropdown*`)
6. **QA**: Pozitif test (tüm stiller) + regresyon (marker/model/route koruma)

## Reddedilen Alternatifler

| Alternatif | Gerekçe |
|---|---|
| Haritayı yeniden kurarak stil değişimi (`destroy`/`create`) | Marker/state kaybı, görsel kesinti, performans maliyeti |
| UI toggle'ı map canvas overlay'inde (alt-orta) | Kontrol grubu dağılır; kullanıcı stil tercihini üst aksiyon alanında bekler |
| Cycle buton (tek tuşla sırayla dönen) | Kullanıcı hangi stile geçeceğini bilemez, aradığı stili bulana kadar çok tıklama gerekir; dropdown menü daha keşfedilebilir |
| Cycle'a `historical` dahil etmek | Henüz gerçek bir `historical` stili yok; `standard` fallback'i kullanıcıya boş seçenek sunar |
| Stil URL'sini env'den okumak | Stil URL'leri sabit, güvenli kaynaktır; env pollution riski artar (güvenlik: azaltılmış saldırı yüzeyi) |
| Stil değişimini server-side session'da saklamak | v1'de kişiselleştirme (login gerekmez); kullanıcı tercihi local storage'da tutulabilir ancak güvenlik gerektirmez |

## Riskler / Rollback

| Risk | Olasılık | Etki | Mitigasyon |
|---|---|---|---|---|
| `map.setStyle(url)` varsayılan (diff:true) stil değişiminde geçici boş ekran | Düşük | Kısa süreli görsel boşluk | Mapbox diff algoritması yalnızca değişen tile/layer'ları yeniden yükler; marker/layer'lar korunur |
| Mapbox dark-v11 stil URL'si gelecekte değişir/deprecate olur | Düşük | `'night'` stil çalışmaz | Sabit URL; Mapbox sürüm notları takip edilir; MapLibre geçişi alternatif |
| Kullanıcı gece modunda marker/metin görünürlüğü düşük bulur | Orta | Kullanıcı deneyimi sorunu | Varsayılan marker palette'i dark-v11 ile uyumludur (emoji/ikon); test edilecek |
| `historical` stili ileride eklendiğinde menü genişletilmeli | Düşük | UI güncellemesi | O aşamada UX kararı alınır; menüye ekleme kolaydır |

**Rollback:** `'night'` tipten çıkarılabilir (tip değişikliği breaking change'dir;
ancak v1 henüz production'da değilse sorunsuz). `setStyle()` kontrattan
çıkarılırsa adapter ve UI kodu da kaldırılmalıdır — hepsi aynı PR'da yapılır.

## Doğrulama Planı (Güncellendi)

1. **Birim testi:** `MapStyleId` tipi `'night'` literal'ını kabul eder.
2. **Birim testi:** Mapbox adapter `setStyle('night')` → `STYLE_URLS.night` çağrılır, `map.setStyle(url)` tetiklenir.
3. **Birim testi:** Bilinmeyen `styleId` → no-op (exception atmaz).
4. **Birim testi:** Aynı stil tekrar → dedup çalışır (`lastStyleId` kontrolü), `map.setStyle` tekrar çağrılmaz.
5. **Entegrasyon testi:** Stil değişiminden sonra mevcut marker ve route layer'ları kaybolmaz.
6. **CSP doğrulama:** Production URL'de dark-v11 yüklenir — CSP hatası oluşmaz.
7. **Regression testi:** `'historical'` ve `'standard'` stilleri hala çalışır, `setStyle` diğer kontrat metotlarını etkilemez.
8. **Component testi:** CityQuickActions stil dropdown'ı render edilir, seçenekler tıklanabilir, seçim sonrası menü kapanır.
8. **Accessibility testi:** Buton aria-label'i dil dosyasından okur, klavye
   ile erişilebilir (Tab + Enter/Space).