# 12. Sponsorlu Mekan Ranking Algoritması ve Güvenlik Kuralları

## 12.1 Temel İlkeler

- Yakınlık çok önemlidir.
- Sponsorlu mekanlar açıkça “Sponsorlu” etiketiyle gösterilir.
- Sponsor içerikler tarihi içerikleri etkilemez.
- Sponsorluk tarihi geçmişse mekan sponsor olarak gösterilmez.
- Çok uzak sponsorlar varsayılan olarak önerilmez.
- Kullanıcı deneyimi yanıltıcı olmamalıdır.
- Sponsor ranking sistemi admin tarafından kontrol edilebilir olmalıdır.
- Sponsor boost yalnızca server-side hesaplanır.
- Client’tan gelen sponsor parametreleri kabul edilmez.

## 12.2 Öneri Türleri

| Tür | Kapsam | Sponsor Türü |
|---|---|---|
| food | Yemek önerileri | restaurant, local_food, breakfast, fast_food |
| break | Mola önerileri | cafe, coffee_shop, tea_garden, dessert_shop, rest_point |

## 12.3 Girdi Parametreleri

Girdi olarak:

- citySlug
- userLocation
- type
- radiusMeters
- limit
- lang
- openNowOnly
- showSponsored

Varsayılanlar:

- radiusMeters = 800
- limit = 10
- openNowOnly = false
- showSponsored = true

Güvenlik:

- type enum whitelist ile doğrulanır.
- radiusMeters bounded olur.
- limit bounded olur.
- userLocation validate edilir.
- lang whitelist ile doğrulanır.

## 12.4 Aday Mekân Filtreleme

Filtreler:

- place.city.slug === citySlug
- place.published === true
- place.category in allowedCategories
- distance <= maxRadius
- activeSponsorship.dateValid === true

Sponsor aktiflik kontrolü:

- activeSponsorship.active === true
- now >= startDate
- now <= endDate

## 12.5 Mesafe Hesaplama

- Haversine formülü kullanılır.
- Mesafe metre cinsinden hesaplanır.
- distanceMeters negatif olamaz.

## 12.6 Skorlama

Skor bileşenleri:

- baseScore
- distance penalty
- openNowBonus
- adminPriorityWeight
- sponsorBoost
- categoryMatchBonus
- featureBonus

Önerilen katsayılar:

- baseScore = 100
- distanceWeight = 60
- openNowBonus = 15
- adminPriorityWeight = 2
- sponsorBoost = 20
- categoryMatchBonus = 10
- featureBonus = 5

## 12.7 Sponsor Boost Kuralları

Sponsor boost yalnızca şu koşullarda uygulanır:

- showSponsored true ise
- sponsorship active ise
- now startDate ve endDate arasında ise
- distance <= sponsorship.radiusMeters ise

Sponsor boost hesaplaması:

- baseSponsorBoost + priority * sponsorPriorityWeight

Önerilen:

- baseSponsorBoost = 15
- sponsorPriorityWeight = 1
- maxSponsorBoost = 30

## 12.8 Sponsor Limitleri

Kullanıcı deneyimini korumak için:

- maxSponsoredResults = 3
- maxSponsoredRatio = 0.3

Örnek:

- limit = 10 ise en fazla 3 sponsorlu sonuç gösterilir.

## 12.9 Sponsorlu Sonuç Yerleştirme

Kurallar:

- Sponsorlu sonuçlar mümkünse ilk 3 içinde gösterilir.
- Sponsorlu sonuç tüm listeyi domine etmez.
- En yakın organik sonuç gizlenmez.
- Kullanıcı sponsorları gizlediyse sponsor gösterilmez.
- Sponsor etiketi görünür olur.
- Sponsor etiketi çoklu dilde gösterilir.

## 12.10 Sponsor Güvenlik Kuralları

- Sponsor campaign alanları sanitize edilir.
- Sponsor label XSS içermez.
- SponsoredLink yalnızca http/https olabilir.
- SponsoredPhone validate edilir.
- Sponsor analytics eventleri rate limit edilir.
- Sponsor tıklama eventleri PII içermez.
- Sponsorluk geçmişi audit log’da tutulur.
- Sponsor Manager tarihi eser içeriklerini değiştiremez.

## 12.11 Sponsor Analytics Eventleri

- sponsor_viewed
- sponsor_clicked
- sponsor_call_clicked
- sponsor_route_added
- sponsor_place_opened

Event payload’da:

- placeId
- sponsorshipId
- campaign
- distanceMeters
- position
- citySlug
- lang

PII yasaktır:

- e-posta
- telefon
- kullanıcı adı
- precise persistent location

---
