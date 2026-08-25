---
name: incident-response
description: Security monitoring, alert conditions, incident severity and response playbooks.
compatibility: opencode
---

Use for spec.md §17.1-§17.5 and security operations changes.

Monitoring inputs:
- failed login and failed MFA
- authorization failures and CSRF failures
- rate-limit blocks
- upload validation failures and malware scan failures/positives
- sponsorship configuration changes/anomalies
- admin role/settings/publish changes
- unexpected API error spikes

Alert conditions:
- Define alert rules for the spec-required events, with thresholds/windowing kept config-driven rather than hard-coded in application logic.
- Alerts must identify enough context for triage without leaking passwords, tokens, secrets or unnecessary PII.
- Critical security indicators must not depend solely on application UI telemetry.

Severity model:
- Define at least Critical, High, Medium and Low with explicit impact/urgency criteria.
- Critical/High handling must specify owner, containment action, escalation path and verification before closure.
- A monitoring rule is not complete until its alert destination and response owner are known.

Containment and recovery:
- For a compromised admin, deactivate the account and invalidate active sessions/tokens.
- For malicious uploads, quarantine the file and remove/block public access.
- Preserve relevant audit/security evidence without exposing secrets.
- Apply the minimum necessary containment first, then eradicate and recover.
- Critical incidents require a fast patch path and explicit re-test before closure.
- Data-breach cases trigger legal/privacy notification assessment as required.
- Every material incident ends with a post-mortem and corrective actions.

Verification:
- Test alert generation with safe synthetic events.
- Test the compromised-admin and malicious-upload containment paths.
- Verify logging/audit evidence remains available after containment.
- Confirm production recovery/rollback procedures are documented and exercised where applicable.
