# Context and Token Discipline

- Start with the task brief, then load only the smallest relevant `docs/spec/` modules. Do NOT read the full `spec.md` by default.
- Use `docs/spec/INDEX.md` and `docs/project/context-routing.md` for routing; start with 1–3 modules and expand only when a discovered dependency requires it.
- `00-project-core.md` is the normal global context; add `01-security-core.md` for security/trust-boundary work and `17-testing-acceptance.md` for test/acceptance work.
- Discover candidate files with targeted glob/grep before reading them.
- For files over 300 lines, locate the relevant symbol/section first and read only the necessary range; read the full file only when global structure is required for correctness.
- Reuse the task brief, affected-file list and prior decisions; do not re-read unchanged context unless verification requires it.
- Pass compact, structured task briefs between agents. Include only: goal, scope/out-of-scope, relevant spec modules, affected files/modules, ownership constraints, required skills, acceptance criteria, tests, and edit permission.
- Skill usage is task-scoped: use only skills explicitly listed in the task brief. Do not load additional skills unless the discovered dependency is necessary to complete or verify the task.
- Prefer git diffs and focused file excerpts during implementation/review; avoid repeating unchanged context.
- Stop exploratory reads once relevant ownership, interfaces and affected files are known.
- Stop immediately after acceptance criteria and targeted tests are satisfied; do not perform exploratory reads or extra review rounds without a concrete blocker, failed check or newly affected dependency.