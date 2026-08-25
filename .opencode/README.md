# İznik 3D Rehber — Final OpenCode Agent/Skill Setup

This package is a deliberate hybrid of the four submitted designs:

- ChatGPT: strong separation of orchestrator/architect/implementation/security/QA and modular domain skills.
- Claude: central ownership of shared security primitives and dependency-aware orchestration.
- Kimi: detailed negative/security testing and TDD-oriented verification.
- Qwen: explicit task definition, specialist routing and release gate discipline.

## Agents

- orchestrator — primary coordinator
- architect — architecture/contracts/boundaries
- implementer — main feature implementation
- backend-api — API/security backend specialist
- admin-frontend — admin UI specialist
- public-web — public Next.js pages and public SEO surfaces
- map-3d-pwa — map/geospatial/3D, audio, PWA/offline and native/Capacitor portability specialist
- security-reviewer — independent read-only security gate
- qa-tester — acceptance/regression/security tests
- infra-deployment — secrets, infrastructure, deployment and monitoring wiring

## Recommended flow

`orchestrator → architect (when needed) → implementation specialist → security-reviewer → qa-tester → fix → re-review/retest`

For infrastructure/security operations: `orchestrator → architect (when needed) → infra-deployment → security-reviewer → qa-tester/release-gate`.

Not every task needs every agent. Small isolated changes may use `implementer → qa` or `backend-api → security-review → qa`.

## Skill philosophy

Skills are reusable rule packs, not autonomous agents. Load the smallest applicable set. `project-security-rules` is the universal baseline.

## Important ownership rule

Do not duplicate shared RBAC, audit logging, validation, translation sanitization, SEO infrastructure, incident-response policy or provider primitives. The owning implementation is reused by other agents.


## Canonical infrastructure ownership

Additional cross-cutting ownership: `seo-multicity` → public-web, `infra-deployment-security` → infra-deployment, `incident-response` → infra-deployment/security operations, `i18n-content-security` → backend-api, `supply-chain-security` → security-reviewer + infra-deployment CI wiring.

Shared security/infrastructure primitives have one owner. Agents must import canonical implementations such as `requireRole()` and `writeAuditLog()` rather than reimplementing them locally. See `AGENTS.md` and the `canonical-infrastructure-ownership` skill.
