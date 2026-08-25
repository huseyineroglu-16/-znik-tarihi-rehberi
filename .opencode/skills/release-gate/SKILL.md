---
name: release-gate
description: Production release security gate based on spec.md.
compatibility: opencode
---

Before release verify applicable:
- no high/critical vulnerabilities
- security checklists complete
- admin MFA enabled
- secrets rotated/configured safely
- backup restore tested
- audit log live
- rate limits validated in production config
- security headers validated on production URL
- upload pipeline tested in staging
- API authorization matrix passed
- dependency audit and secret scan clean
- CSRF + HTTPS enabled
- admin excluded from sitemap/robots indexing
- published-only sitemap and canonical/hreflang/x-default checks pass
- robots.txt and legacy redirect allowlist checks pass
- structured-data/meta sanitization checks pass
- infrastructure secrets/environment/DB/CDN/container checks pass
- monitoring alerts and incident-response ownership/runbooks are present

Release is blocked if any mandatory gate fails.
After release monitor failed login, API errors, upload failures, rate-limit blocks, audit anomalies, sponsor changes and dependency alerts.
