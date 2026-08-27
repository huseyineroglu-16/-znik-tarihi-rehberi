# Context Routing

Use the smallest spec set that can establish correctness.

| Task signal | First modules | Add only if dependency appears |
|---|---|---|
| Project/architecture | 00-project-core, 01-security-core | 03-data-model, 11-native-capacitor |
| Admin/auth/RBAC | 02-admin-auth-rbac | 03-data-model, 04-api, 06-upload-media-security |
| API | 04-api | 02-admin-auth-rbac, 03-data-model, 05-nextjs-web-security, 12-privacy-kvkk |
| Public page/SEO | 05-nextjs-web-security, 09-seo-multicity | 00-project-core, 07-map-3d-security, 10-pwa-offline-security, 12-privacy-kvkk |
| Upload/media | 06-upload-media-security | 02-admin-auth-rbac, 04-api, 03-data-model |
| Map/3D/PWA | 07-map-3d-security, 10-pwa-offline-security | 11-native-capacitor, 05-nextjs-web-security |
| Sponsor | 08-sponsor-ranking | 04-api, 03-data-model, 12-privacy-kvkk |
| Infrastructure | 14-infra-deployment | 13-logging-monitoring-incident, 15-supply-chain, 18-release |
| Security review | task-specific module(s) + 01-security-core | expand only from diff/dependency |
| QA | task-specific module(s) + 17-testing-acceptance | expand only for cross-cutting regression |
