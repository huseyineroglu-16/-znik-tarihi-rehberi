# Canonical Ownership

The canonical ownership map is defined in `AGENTS.md` §4.
This file exists as a compact routing reference for agents.

- auth/session/RBAC → `auth-rbac`
- audit → `audit-logging`
- API validation/rate limit/safe errors → `api-security` / `backend-api`
- uploads → `upload-media-security`
- provider interfaces → `project-architecture`
- public SEO surfaces → `public-web` + `seo-multicity`
- infrastructure/deployment → `infra-deployment`
- incident policy → `incident-response`
- i18n validation/sanitization → `i18n-content-security`
- supply chain policy → `supply-chain-security`

Never create a semantically equivalent duplicate of a canonical primitive.
