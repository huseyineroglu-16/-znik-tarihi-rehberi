---
name: qa-acceptance
description: Positive and negative feature acceptance testing.
compatibility: opencode
---

Every relevant feature gets explicit tests with ID, preconditions, steps, expected result and security relevance.

Negative tests should include applicable:
- unauthorized access
- forbidden role/city access
- invalid input/unknown fields/oversized payload
- draft leakage
- XSS/injection
- SSRF/open redirect/QR abuse
- malformed/mime-spoofed/oversized upload
- sponsor expired/radius/ratio bypass
- admin/auth cache leakage
- offline checksum failure
- missing/invalid security headers

Do not PASS on happy-path tests alone.
