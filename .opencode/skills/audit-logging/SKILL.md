---
name: audit-logging
description: Central audit-log contract and event coverage.
compatibility: opencode
---

Use one shared audit writer. Do not create competing log writers.

Audit privileged/security events including:
- login/logout/failure/MFA failure
- create/update/delete
- publish/unpublish
- upload/scan failure
- sponsorship change
- role change
- settings change
- authorization failure
- rate-limit security block

Fields as applicable:
actorId, action, entityType, entityId, cityId, beforeData summary, afterData summary, ipAddress, userAgent, requestId, result, createdAt.

Never log passwords, tokens, secrets or unnecessary PII.
Prefer append-only/immutable storage and defined retention.
