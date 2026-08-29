# İznik 3D Rehber — OpenCode Project Rules

## 1. Source of truth

`spec.md` is the single binding technical and security specification. `docs/spec/*.md` are verbatim working shards extracted from it for context efficiency.

- MUST / ZORUNLU => mandatory.
- MUST NOT / YASAK => prohibited.
- SHOULD / ÖNERİ => apply unless there is a documented reason not to.
- Never invent a project requirement silently.
- If the spec is ambiguous or contradictory, stop and report the ambiguity before implementation.
- A feature is not done until applicable security and acceptance criteria pass.
- Do not treat a module as an independent source of requirements; it mirrors the master spec.
- When `spec.md` changes, regenerate the affected `docs/spec/` modules before relying on them.

Use `docs/spec/INDEX.md` and `docs/project/context-routing.md` to select the smallest relevant module set.
Relevant spec module references must be included in every non-trivial task.

## 2. Architecture principles

- v1 is a Next.js PWA.
- Mapbox is the initial provider; domain logic must remain portable to MapLibre.
- The system starts single-city but must remain city-scoped and multi-city ready.
- Device capabilities live behind provider/adapter interfaces for future Capacitor support.
- Public client, application server, database, object storage/CDN, external services and admin users are separate trust boundaries.
- All authorization is server-side.
- Client input is untrusted.
- Fail closed; default deny; least privilege; defense in depth.
- Secrets never enter client bundles, localStorage, logs or public responses.
- Public APIs return published content only.
- State-changing privileged actions are auditable.

## 3. Work protocol

For meaningful work:

1. Orchestrator defines a measurable task and relevant spec modules.
2. Architect is used for non-trivial architecture, contracts, data boundaries or cross-cutting changes.
3. Implementer or a domain specialist implements the smallest coherent change.
4. Security reviewer performs an independent review when security boundaries are crossed; security-sensitive work always requires review.
5. QA runs positive and negative acceptance tests plus relevant regression/security tests.
6. Failed checks are routed back to the responsible implementation agent.
7. Orchestrator closes the task only when Definition of Done and release gates are satisfied.

Do not parallelize mutually dependent foundational changes.

## 4. Canonical ownership — HARD RULE

Cross-cutting infrastructure has exactly one canonical implementation and one policy owner. Agents reuse existing implementations instead of creating competing copies.

### Policy owners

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

### Implementation owners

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

### Mandatory reuse rules

1. Before creating a helper related to auth, authorization, audit, validation, rate limiting, uploads, providers, SEO redirects or supply-chain controls, search the existing codebase for an equivalent.
2. If an equivalent exists, reuse it.
3. If it is insufficient, modify or request modification of the owning implementation; do not create a parallel primitive.
4. Agents MUST NOT duplicate, fork, copy or wrap-for-semantic-equivalence canonical security logic.
5. Domain modules may add domain-specific policy/configuration, but MUST call canonical primitives for cross-cutting security behavior.
6. Duplicate canonical infrastructure is a code-review defect; security-sensitive duplicates are a BLOCK.
7. Tests MUST exercise the canonical implementation.

### Canonical examples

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

## 5. Security invariants

- Admin MFA and RBAC are mandatory.
- Admin mutation CSRF protection is mandatory.
- Public API published filtering is mandatory.
- Input validation is server-side.
- Unsafe URL schemes are rejected.
- Arbitrary server-side fetch and arbitrary redirects are forbidden.
- Uploads require extension + server-detected MIME + magic bytes + size + type-specific checks + malware scan + quarantine/approval before public publication.
- Sponsor boost is server-side only, bounded and labeled.
- Admin/authenticated responses are not service-worker cached.
- Offline packages require checksum validation before activation.
- Security headers, HTTPS and rate limits are required before production release.

## 6. Definition of Done

A task is done only when applicable items are satisfied:

- [ ] Input validation
- [ ] Authorization
- [ ] Audit logging for privileged mutations
- [ ] Safe error handling
- [ ] Rate limiting where applicable
- [ ] Published/public exposure filtering
- [ ] XSS/injection/SSRF/open-redirect checks as applicable
- [ ] Upload security as applicable
- [ ] Privacy checks as applicable
- [ ] Positive tests
- [ ] Negative/security tests
- [ ] Security review when required
- [ ] No unresolved high/critical security finding

## 7. Prohibitions

- Client-side authorization as the only authorization layer
- Raw SQL string concatenation
- eval / dynamic code execution
- Unsanitized HTML injection
- Secrets in source/client bundles/localStorage/logs
- Production HTTP
- Wildcard CORS with credentials
- Arbitrary server-side URL fetching
- Arbitrary redirects
- Public draft/unpublished content
- Executable uploaded content
- Client-controlled sponsor boost


## 8. Context and token discipline

- Start with the task brief, then load only the smallest relevant `docs/spec/` modules. Do NOT read the full `spec.md` by default.
- Use `docs/spec/INDEX.md` and `docs/project/context-routing.md` for routing; start with 1–3 modules and expand only when a discovered dependency requires it.
- `00-project-core.md` is the normal global context; add `01-security-core.md` for security/trust-boundary work and `17-testing-acceptance.md` for test/acceptance work.
- Discover candidate files with targeted `glob`/`grep` before reading them.
- For files over 300 lines, locate the relevant symbol/section first and read only the necessary range; read the full file only when global structure is required for correctness.
- Reuse the orchestrator task brief, affected-file list and prior decisions; do not re-read unchanged context unless verification requires it.
- Pass compact, structured task briefs between agents. Include only: goal, scope/out-of-scope, relevant spec modules, affected files/modules, ownership constraints, required skills, acceptance criteria, tests, and edit permission.
- Skill usage is task-scoped: use only skills explicitly listed in the task brief. Do not load additional skills unless the discovered dependency is necessary to complete or verify the task.
- Prefer git diffs and focused file excerpts during implementation/review; avoid repeating unchanged context.
- Stop exploratory reads once relevant ownership, interfaces and affected files are known.
- Stop immediately after acceptance criteria and targeted tests are satisfied; do not perform exploratory reads or extra review rounds without a concrete blocker, failed check or newly affected dependency.
- Handoffs MUST use this compact schema unless a specialist needs fewer fields:
  `status: PASS|WARN|FAIL|BLOCK; changed: []; files: []; decisions: []; tests: []; risks: []; blockers: []; next: ""`
- Handoffs must contain only information needed by the next agent; never restate the task, full spec text, or unchanged context.

## 9. Dual-IDE support (OpenCode + Antigravity)

This project is designed to work with both OpenCode and Google Antigravity.

### Skill sharing

All skills live canonically in `.opencode/skills/<name>/SKILL.md`. Symlinks in `.agents/skills/<name>/` point to the canonical location, so Antigravity discovers them automatically at its default `.agents/skills/` path.

**Maintain only `.opencode/skills/`.** When adding or updating a skill:
1. Create/edit `SKILL.md` in `.opencode/skills/<name>/`
2. The symlink in `.agents/skills/<name>/` requires no additional action — it resolves to the canonical source.

### Agent definitions (subagents)

All 10 OpenCode agents have Antigravity-compatible equivalents in `.agents/agents/<name>.md`. This is the **only** Antigravity configuration needed — rules are embedded directly in each agent's system prompt, so separate `.agents/rules/` files are **not required**.

| Agent | File | OpenCode source |
|---|---|---|
| orchestrator | `.agents/agents/orchestrator.md` | `.opencode/agents/orchestrator.md` |
| architect | `.agents/agents/architect.md` | `.opencode/agents/architect.md` |
| implementer | `.agents/agents/implementer.md` | `.opencode/agents/implementer.md` |
| security-reviewer | `.agents/agents/security-reviewer.md` | `.opencode/agents/security-reviewer.md` |
| qa-tester | `.agents/agents/qa-tester.md` | `.opencode/agents/qa-tester.md` |
| backend-api | `.agents/agents/backend-api.md` | `.opencode/agents/backend-api.md` |
| public-web | `.agents/agents/public-web.md` | `.opencode/agents/public-web.md` |
| admin-frontend | `.agents/agents/admin-frontend.md` | `.opencode/agents/admin-frontend.md` |
| map-3d-pwa | `.agents/agents/map-3d-pwa.md` | `.opencode/agents/map-3d-pwa.md` |
| infra-deployment | `.agents/agents/infra-deployment.md` | `.opencode/agents/infra-deployment.md` |

These Antigravity subagents use proper YAML frontmatter (`name`, `description`, `tools`, `model`, `skills`) and the system prompt body. They are automatically discovered by Antigravity at `.agents/agents/`.

**Maintain both.** When updating an agent's system prompt or capabilities:
1. Edit `.opencode/agents/<name>.md` (OpenCode format)
2. Also edit `.agents/agents/<name>.md` (Antigravity format) with the same content changes

### Rules

`AGENTS.md` is the canonical OpenCode rule source. OpenCode agents read it directly. For Antigravity, the same rules are embedded in each subagent's system prompt — no separate rules files needed.

### Version control

Both `.opencode/` and `.agents/` directories are committed to git. `.opencode/node_modules/` is gitignored.
