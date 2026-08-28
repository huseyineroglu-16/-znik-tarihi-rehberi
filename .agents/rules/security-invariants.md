# Security Invariants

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