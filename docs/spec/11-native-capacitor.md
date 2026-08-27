# 15. Native / Capacitor Dönüşüm Güvenliği

## 15.1 Strateji

Uygulama v1’de PWA olarak geliştirilir. Tüm cihaz özellikleri servis katmanı arkasına alınır. Böylece ileride:

Web Provider → Capacitor Provider

değişimi yapılabilir.

## 15.2 Provider Soyutlaması

Aşağıdaki provider’lar abstraction arkasında olmalıdır:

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

## 15.3 Platform Detection

- Runtime platform detection yapılır.
- Capacitor platformları: ios, android
- Web fallback güvenli olur.
- Feature detection olmadan native plugin çağrılmaz.

## 15.4 Native Güvenlik Kuralları

- Doğrudan browser API kullanımı yasaktır; provider kullanılır.
- Capacitor plugin permission’ları just-in-time istenir.
- Location permission v1’de foreground kullanım içindir.
- Background location garantisi verilmez.
- Secure storage kullanılmalı; plaintext token saklanmamalı.
- Webview hardening uygulanmalı.
- Gereksiz native plugin eklenmemeli.
- Deep link ve universal linkler validate edilmeli.
- QR okutma sonucu gelen URL internal allowlist ile işlenmeli.
- App secret’ları mobile bundle’a gömülmemeli.
- Certificate pinning kritik API iletişimi için değerlendirilmeli.
- Native build’lerde code signing zorunludur.
- Store metadata gizlilik bilgilerini doğru yansıtmalıdır.

## 15.5 Capacitor Plugin Güvenlik Listesi

- Geolocation
- Preferences
- Filesystem
- Share
- Push Notifications
- Network
- Haptics
- Splash Screen
- Status Bar
- App

Kurallar:

- Her plugin minimum version takip edilir.
- Plugin permission flow kullanıcıya açıklanır.
- Kullanıcı izin reddederse uygulama güvenli fallback sunar.

---
