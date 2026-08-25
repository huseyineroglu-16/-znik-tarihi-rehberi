---
name: project-architecture
description: Architecture, trust boundaries, contracts, data model and migration rules.
compatibility: opencode
---

Use for architecture/cross-cutting changes.

Required considerations:
- Client, app server, DB, object storage/CDN, external services and admin trust boundaries
- public/admin data isolation
- city-scoped access
- domain vs infrastructure boundaries
- API contracts
- provider/adapters for map, routing, geolocation, storage, audio, share, analytics and platform
- Mapbox→MapLibre portability
- PWA→Capacitor portability
- dependency and migration/rollback risk
- ownership of shared security primitives

Output should identify boundaries, interfaces, dependencies, risks and verification.
