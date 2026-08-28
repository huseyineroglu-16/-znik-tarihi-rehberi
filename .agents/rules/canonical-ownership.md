# Canonical Ownership — HARD RULE

Cross-cutting infrastructure has exactly one canonical implementation and one policy owner. Reuse existing implementations instead of creating competing copies.

## Policy owners

- `auth-rbac`: authentication, session and RBAC policy.
- `audit-logging`: audit writer/schema policy.
- `api-security`: request validation, safe error and rate-limit primitives.
- `upload-media-security`: upload validation, quarantine and publish-gate policy.
- `project-architecture`: provider interfaces and shared architectural contracts.
- `seo-multicity`: public canonical/hreflang/x-default, sitemap, robots.txt, structured-data, metadata and approved legacy redirects.
- `infra-deployment-security`: secrets, environment separation, DB/CDN/network/container/deployment controls.
- `incident-response`: alert conditions, severity, containment and incident playbooks.
- `i18n-content-security`: language whitelist, translation validation and sanitization policy.
- `supply-chain-security`: dependency, lockfile, package-risk and CI supply-chain security policy.

## Implementation owners

- `auth-rbac` implementation owns canonical auth/session/RBAC helpers.
- `audit-logging` owns `writeAuditLog()`, the audit persistence/schema and event helpers.
- `backend-api` owns canonical server-side request/translation validation paths and consumes `api-security` primitives.
- `upload-media-security` owns the canonical upload pipeline implementation.
- `project-architecture` owns provider interfaces; domain agents implement adapters behind those contracts.
- `public-web` owns public Next.js page rendering and public SEO/metadata/robots/sitemap/redirect surfaces using `seo-multicity`.
- `admin-frontend` owns admin UI and admin-managed SEO/content fields; it does not own public SEO rendering.
- `map-3d-pwa` owns map/geospatial/3D behavior, audio provider implementation, PWA/service-worker/offline-package behavior and native/Capacitor provider boundaries, embedded behind `public-web`'s page shell.
- `infra-deployment` owns deployment files, runtime infrastructure configuration, container definitions and CI/CD deployment wiring.
- `infra-deployment` owns infrastructure-backed monitoring/alert wiring; `incident-response` owns the incident policy/playbooks and `security-reviewer` independently reviews security-critical controls.

## Mandatory reuse rules

1. Before creating a helper related to auth, authorization, audit, validation, rate limiting, uploads, providers, SEO redirects or supply-chain controls, search the existing codebase for an equivalent.
2. If an equivalent exists, reuse it.
3. If it is insufficient, modify or request modification of the owning implementation; do not create a parallel primitive.
4. MUST NOT duplicate, fork, copy or wrap-for-semantic-equivalence canonical security logic.
5. Domain modules may add domain-specific policy/configuration, but MUST call canonical primitives for cross-cutting security behavior.
6. Duplicate canonical infrastructure is a code-review defect; security-sensitive duplicates are a BLOCK.
7. Tests MUST exercise the canonical implementation.

## Canonical examples

Allowed:
```ts
import { requireRole } from '@/lib/auth/requireRole';
import { writeAuditLog } from '@/lib/audit/writeAuditLog';
```

Forbidden:
```ts
function requireRole(...) { /* local copy */ }
function writeAuditLog(...) { /* local copy */ }
```

A feature agent that needs a new capability must extend the owning primitive through its owner, not create a second primitive.