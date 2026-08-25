---
name: auth-rbac
description: Authentication, MFA, session and server-side RBAC rules.
compatibility: opencode
---

MUST:
- unique admin accounts
- MFA for privileged roles
- password hashing with Argon2id/bcrypt/scrypt
- >=12-character password minimum
- secure, HttpOnly, Secure, SameSite cookies for sessions
- idle/absolute timeouts as specified
- server-side invalidation on logout/deactivation
- rate-limit login/reset
- default deny RBAC
- city-scoped authorization
- separation of duties (Editor cannot publish)
- server-side authorization on every protected action
- CSRF protection for cookie-based admin mutations

Never rely on UI hiding for authorization.
