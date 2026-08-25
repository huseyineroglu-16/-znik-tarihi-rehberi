---
name: supply-chain-security
description: Dependency and software supply-chain security policy for packages, lockfiles, CI and build artifacts.
compatibility: opencode
---

Use for dependency additions/upgrades, CI supply-chain changes and release security review.

Dependency policy:
- Prefer maintained, necessary dependencies with a documented reason.
- Keep package versions and lockfile deterministic.
- Review package advisories and transitive risk before adoption.
- Do not add a dependency solely to duplicate existing project functionality.
- Remove abandoned or unnecessary packages when practical.

Repository integrity:
- Lockfiles must be committed and validated in CI.
- Secrets and credentials must never be introduced through dependencies, scripts or build config.
- Dependency install scripts must be reviewed when they execute with elevated build permissions.

CI controls:
- Run dependency vulnerability scanning on pull requests and release builds.
- Run secret scanning and SAST where configured.
- Scan build artifacts and containers where applicable.
- Produce or retain an SBOM when the deployment environment supports it.
- Critical/high findings block release unless an explicit, documented exception is approved by the security owner.

Ownership:
- `backend-api`/feature agents may request a dependency; `infra-deployment` owns CI/deployment wiring.
- `security-reviewer` independently reviews high-risk dependency changes.
- Agents must not weaken scanning or suppress a finding merely to make CI pass.

Tests/evidence:
- package/lockfile diff reviewed
- advisory scan result
- build/test result
- artifact/container scan where applicable
- explicit risk/exception record when a finding is accepted
