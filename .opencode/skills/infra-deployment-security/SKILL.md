---
name: infra-deployment-security
description: Secrets, environments, database, storage/CDN, network, container and deployment security.
compatibility: opencode
---

Use for spec.md §18 and deployment/release infrastructure changes.

Secrets:
- Never commit secrets or real .env files.
- Production secrets come from an approved secret manager or secure environment injection.
- Keep Mapbox secret tokens, DB credentials and JWT/session secrets server-side.
- Document and exercise secret rotation without exposing secret values.

Environment separation:
- Keep development, staging and production configuration distinct.
- Never use production data in development unless anonymized as required.
- Disable debug mode and verbose internal errors in production.
- Make security-sensitive configuration explicit and environment-specific.

Database:
- Database is not directly public.
- Use a least-privilege DB identity.
- Manage pooling and connection limits safely.
- Encrypt backups and verify restore procedures.
- Apply migrations in a controlled, rollback-aware sequence.

Storage/CDN:
- Public media is served through the intended CDN/storage path.
- Quarantine/private storage is not publicly readable.
- Define explicit cache policies.
- Use short-lived signed URLs when private access requires them.
- Prevent executable content from being served as executable media.
- Set safe Content-Disposition behavior for downloadable content.

Network:
- HTTPS is mandatory in production.
- Keep WAF/DDoS/reverse-proxy controls configurable where used.
- Admin IP allowlisting may be optional but must not replace authentication/RBAC.
- Preserve API gateway/reverse-proxy rate-limiting controls.

Container/deployment:
- Prefer current maintained base images and minimal packages.
- Prefer non-root execution.
- Provide a health check.
- Keep deployment rollback/recovery steps documented and testable.
- Do not weaken application security controls to make deployment pass.

Canonical ownership:
- Infra agent owns deployment files, runtime infrastructure configuration, container definitions and CI/CD deployment wiring.
- Application agents consume the resulting runtime contracts and must not create parallel deployment/security infrastructure.
