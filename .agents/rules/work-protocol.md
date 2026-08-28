# Work Protocol

For meaningful work:

1. Define a measurable task and relevant spec modules.
2. Use architect for non-trivial architecture, contracts, data boundaries or cross-cutting changes.
3. Implement the smallest coherent change.
4. Perform security review when security boundaries are crossed.
5. Run positive and negative acceptance tests plus relevant regression/security tests.
6. Route failed checks back to the responsible implementation.
7. Close the task only when Definition of Done and release gates are satisfied.

Do not parallelize mutually dependent foundational changes.