---
name: pwa-offline
description: PWA manifest, service worker, cache and offline package integrity rules.
compatibility: opencode
---

Manifest:
- HTTPS icons and trusted URLs
- internal start_url and correct scope
- minimum permissions

Service worker:
- explicit cache allowlist
- never cache admin pages or authenticated API responses
- version caches and remove obsolete versions
- use hashed/versioned assets

Offline packs:
- versioned
- published content only
- city scoped
- HTTPS transport
- checksum verified before activation
- corrupt/invalid package rejected
- old packs cleaned safely

Storage:
- no secrets/tokens in localStorage/IndexedDB
- validate stored JSON
- provide clear-data behavior
