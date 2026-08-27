# OpenCode Configuration

## Context-efficient specification usage

- `spec.md` is the master specification and must remain at project root.
- Agent work should use `docs/spec/INDEX.md` and the smallest relevant module set.
- Modular spec files are extracted verbatim from the master spec.
- When `spec.md` changes, regenerate `docs/spec/` modules before relying on them.

See `AGENTS.md` §8 and `docs/project/context-routing.md`.
