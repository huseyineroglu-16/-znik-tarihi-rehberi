---
name: api-security
description: Public/admin API validation, authorization, rate limiting, safe errors and transport controls.
compatibility: opencode
---

Public API:
- no auth required where spec says public
- published-only content
- strict slug/lang/bbox/radius/pagination validation
- pageSize <= 100

Admin API:
- authentication + RBAC + city scope
- CSRF on cookie-backed state changes
- audit mutations

All APIs:
- server-side validation
- unknown-field policy
- payload limits
- safe JSON error envelope; no stack traces
- 429 rate limits and Retry-After where possible
- explicit CORS allowlist
- HTTPS/HSTS in production
- parameterized/ORM queries
- no arbitrary fetches or redirects
