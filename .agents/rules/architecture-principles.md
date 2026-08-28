# Architecture Principles

- v1 is a Next.js PWA.
- Mapbox is the initial provider; domain logic must remain portable to MapLibre.
- The system starts single-city but must remain city-scoped and multi-city ready.
- Device capabilities live behind provider/adapter interfaces for future Capacitor support.
- Public client, application server, database, object storage/CDN, external services and admin users are separate trust boundaries.
- All authorization is server-side.
- Client input is untrusted.
- Fail closed; default deny; least privilege; defense in depth.
- Secrets never enter client bundles, localStorage, logs or public responses.
- Public APIs return published content only.
- State-changing privileged actions are auditable.