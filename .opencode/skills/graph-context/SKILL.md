---
name: graph-context
description: Use the project-root dependency graph (graph.json) as the first-pass codebase map for source discovery, dependency tracing, and architecture context.
---

# Graphify Context

Use the project-root dependency graph as the first-pass codebase map when a task requires source discovery, dependency tracing, architecture context, or deciding which files to inspect.

## Graph files

Read these only as needed:
- `/graph.json` — primary machine-readable dependency/module graph.
- `/architecture-graph.json` — layer, boundary, and architectural ownership context.
- `/GRAPH_REPORT.md` — compact human-readable graph summary.
- `/graph.mermaid` — visual graph fallback when relationship topology needs visual inspection.

## Context protocol

1. Do not scan the repository broadly before checking the graph for code-discovery tasks.
2. Start with `graph.json` and identify the smallest relevant set of files/modules plus direct upstream/downstream dependencies.
3. Use `architecture-graph.json` when the task involves boundaries, ownership, layers, or cross-module impact.
4. Use `GRAPH_REPORT.md` when a compact summary is sufficient; use `graph.mermaid` only when relationship topology needs visual inspection.
5. After graph discovery, read only the identified source files and the minimum neighboring files needed to understand the change.
6. Follow discovered dependencies outward only when evidence from the task or inspected code requires it. Do not recursively read the whole graph or codebase.
7. For large files, locate the relevant symbol/range before reading more context.
8. Never treat the graph as source-of-truth for implementation details. Source code, tests, specs, and canonical contracts remain authoritative.
9. Do not edit or regenerate Graphify files unless the task explicitly asks for graph maintenance.
10. If the graph is missing, unreadable, stale, or does not identify the needed area, fall back to targeted `list`/`glob`/`grep`/`read` discovery instead of broad repository scanning.

## Token discipline

Prefer this order:
`graph.json` → relevant module/file paths → targeted source ranges → dependency files only when required.

Avoid:
- full-repository reads
- full `spec.md` reads
- reading every file named by the graph
- loading unrelated dependency branches
- re-reading files already provided by a previous handoff unless their contents may have changed

Return only the dependency/context findings that affect the assigned task.
