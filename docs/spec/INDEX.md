# Spec Module Index

`spec.md` is the master/source-of-truth specification. Agents MUST NOT read it in full by default.
Use the smallest module set needed for the current task.

| Module | Covers master sections | Primary agents | Typical triggers |
|---|---|---|---|
| `00-project-core.md` | §0–3 | orchestrator, architect, all specialists | project scope, architecture, global rules |
| `01-security-core.md` | §4 | architect, security-reviewer, all security-sensitive work | trust boundaries, threats, STRIDE |
| `02-admin-auth-rbac.md` | §5–6 | admin-frontend, backend-api, security-reviewer | admin UI, auth, MFA, sessions, RBAC, CSRF |
| `03-data-model.md` | §7 | architect, backend-api, admin-frontend | entities, fields, data security |
| `04-api.md` | §8 | backend-api, security-reviewer, qa-tester | public/admin API, validation, rate limits, CORS |
| `05-nextjs-web-security.md` | §9 | public-web, admin-frontend, backend-api | Next.js routes, headers, CSP, XSS, SSRF |
| `06-upload-media-security.md` | §10 | admin-frontend, backend-api, security-reviewer | files, GLB, audio, images, quarantine |
| `07-map-3d-security.md` | §11 | map-3d-pwa, public-web, security-reviewer | Mapbox/MapLibre, models, external links |
| `08-sponsor-ranking.md` | §12 | backend-api, public-web, admin-frontend | sponsor ranking, boost, limits, analytics |
| `09-seo-multicity.md` | §13 | public-web, security-reviewer, qa-tester | URLs, canonical, hreflang, sitemap, robots |
| `10-pwa-offline-security.md` | §14 | map-3d-pwa, public-web, security-reviewer | manifest, SW, cache, offline packages |
| `11-native-capacitor.md` | §15 | map-3d-pwa, architect, security-reviewer | Capacitor, providers, native security |
| `12-privacy-kvkk.md` | §16 | backend-api, public-web, security-reviewer | minimization, location, analytics, privacy |
| `13-logging-monitoring-incident.md` | §17 | infra-deployment, security-reviewer, qa-tester | logs, monitoring, alerts, incident response |
| `14-infra-deployment.md` | §18 | infra-deployment, security-reviewer, qa-tester | secrets, DB/CDN/network/container/deploy |
| `15-supply-chain.md` | §19 | infra-deployment, security-reviewer, qa-tester | dependencies, lockfile, CI, package risk |
| `16-secure-coding.md` | §20 | all implementers, security-reviewer | coding prohibitions and secure patterns |
| `17-testing-acceptance.md` | §21–22 | qa-tester, security-reviewer, orchestrator | tests, acceptance, security checklists |
| `18-release.md` | §23–24 | orchestrator, infra-deployment, security-reviewer | release policy, implementation order |
| `19-definitions.md` | §25–26 | all agents only when terminology/results matter | definitions, final constraints |

## Minimal-loading rule

1. Read `AGENTS.md`.
2. Read this index only when routing is unclear.
3. Select 1–3 relevant modules first.
4. Add another module only when a discovered dependency requires it.
5. Never substitute the whole `spec.md` for a few module reads.

## Master/module integrity

The modular files are extracted verbatim from `spec.md`; they are not an alternative source of requirements. When the master spec changes, regenerate the modules.
