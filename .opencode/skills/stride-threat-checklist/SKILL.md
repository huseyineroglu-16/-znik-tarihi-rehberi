---
name: stride-threat-checklist
description: STRIDE-based threat review and mandatory negative security checks.
compatibility: opencode
---

Threat actors:
anonymous attacker; malicious admin; compromised dependency; network attacker; content uploader.

Review:
- Spoofing => MFA/session validation
- Tampering => server validation/checksum/audit log
- Repudiation => immutable/append-only audit
- Information disclosure => published filtering/authz
- DoS => rate limits/payload/pagination
- Elevation => RBAC/default deny

Always test applicable SSRF/open redirect, XSS, injection, upload spoofing, authz bypass, draft leakage, sponsor manipulation, cache leakage and offline checksum failures.

Report: severity, module, evidence, spec reference, remediation, verification.
