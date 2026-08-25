---
name: canonical-infrastructure-ownership
description: Enforce one canonical implementation for shared security and infrastructure primitives.
compatibility: opencode
---

## Purpose

Prevent multiple agents from independently implementing the same security-sensitive helper or shared infrastructure.

## Canonical owners

- `auth-rbac`: `requireRole()`, `requirePermission()`, `requireCityAccess()`, `getCurrentAdmin()`, session/auth guards.
- `audit-logging`: `writeAuditLog()` and audit event/schema helpers.
- `api-security`: request validation, safe error and rate-limit primitives.
- `upload-media-security`: upload validation, quarantine and publication gate.
- `project-architecture`: provider interfaces and shared architectural contracts.
- `seo-multicity`: public canonical/hreflang/x-default, sitemap, robots.txt, structured-data, metadata and approved legacy redirect policy.
- `infra-deployment-security`: secrets, environment separation, DB/CDN/network/container/deployment controls.
- `incident-response`: alert conditions, severity, containment and incident playbooks.
- `i18n-content-security`: language whitelist, translation validation and sanitization policy.
- `supply-chain-security`: dependency, lockfile, package-risk and CI supply-chain security policy.

This list must stay in sync with `AGENTS.md` §4 (Policy owners / Implementation owners). If a new cross-cutting primitive is added to one, add it to the other in the same change.

## Required workflow

1. Search the repository for an equivalent helper before writing one.
2. If a canonical implementation exists, import and use it.
3. If the canonical implementation is insufficient, change the owning module/agent rather than cloning it.
4. Domain code may provide policy/configuration, but it must call the canonical primitive.
5. Add tests to the canonical implementation when behavior changes.
6. Security review must flag duplicate implementations.

## Forbidden

- duplicate `requireRole()` / `requirePermission()` logic
- duplicate `writeAuditLog()` logic
- copied authorization checks that can diverge from canonical RBAC
- local rate-limit engines when the project already has a canonical primitive
- local upload validation pipelines outside the upload owner
- parallel provider interfaces for the same capability
- parallel sitemap/robots/canonical/hreflang/redirect logic outside `seo-multicity`/`public-web`
- local secret handling, DB/CDN/network/container policy outside `infra-deployment-security`/`infra-deployment`
- local incident severity/alerting rules outside `incident-response`
- local translation sanitizers/language-whitelist checks outside `i18n-content-security`/`backend-api`
- local dependency/supply-chain scanning or exception rules outside `supply-chain-security`

## Review check

A change is not complete when a new cross-cutting helper exists without a documented owner and canonical import path.
