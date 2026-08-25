---
name: map-3d-geo
description: Mapbox/MapLibre, geospatial, routing and 3D model rules.
compatibility: opencode
---

- Keep Mapbox behind an adapter/provider so MapLibre can replace it.
- Validate WGS84 lat/lng ranges and bbox geometry.
- Published-only markers/layers on public surfaces.
- Do not trust client-provided coordinates for authorization decisions.
- Validate zoom/scale/rotation and route stop city consistency.
- Haversine distance where spec requires it.
- 3D models come only from trusted CDN/storage.
- Model metadata is sanitized; external model dependencies are allowlisted.
- Viewer must not execute arbitrary embedded scripts/external resources.
- Record checksum and malware scan state for managed models.
