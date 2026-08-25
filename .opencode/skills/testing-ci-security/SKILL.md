---
name: testing-ci-security
description: TDD-oriented verification and CI security checks.
compatibility: opencode
---

Prefer Red → Green → Refactor for new security-sensitive behavior.

Minimum applicable checks:
- lint
- typecheck
- unit tests
- integration/API tests
- security tests

CI/security tooling baseline:
- dependency audit
- secret scanning
- SAST where configured
- license compliance
- build artifact scan
- container scan where applicable
- lockfile/deterministic dependency verification

Use `supply-chain-security` for dependency provenance, package-risk review, lockfile policy, SBOM and CI supply-chain controls.

CI must pass before merge. High/critical security findings block release.
Tests should be committed with the feature.
