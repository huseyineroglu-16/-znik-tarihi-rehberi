---
name: privacy-analytics
description: Privacy, anonymous progress and analytics minimization rules.
compatibility: opencode
---

- Prefer anonymous use.
- anonymousId is random UUID and contains no email/device identity.
- Do not store precise location server-side by default.
- Analytics payloads contain no email, name, phone or persistent precise location.
- Mask/anonymize IP where practical.
- Validate analytics schemas and rate-limit abuse.
- Define retention and user clear-data behavior.
- Keep admin personal data restricted by role.
