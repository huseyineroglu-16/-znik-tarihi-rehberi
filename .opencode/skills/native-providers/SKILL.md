---
name: native-providers
description: Web-to-Capacitor portability and native security rules.
compatibility: opencode
---

Keep device capabilities behind providers/adapters:
MapProvider, RoutingProvider, SearchProvider, GeolocationProvider, StorageProvider, AudioProvider, ShareProvider, NotificationProvider, AnalyticsProvider, PlatformAdapter.

Rules:
- web fallback is safe
- feature detection before native plugin use
- just-in-time permissions
- no plaintext secrets/tokens in mobile bundle
- secure storage for sensitive native data
- validate deep links/QR URLs
- minimize native plugins and permissions
- WebView hardening
- code signing for native builds
