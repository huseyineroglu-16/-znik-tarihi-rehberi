-- Privileged admin roles must never be created or changed with MFA enforcement
-- disabled. NOT VALID keeps deployment compatible with legacy rows; PostgreSQL
-- still checks every new row and every subsequent update. The login route also
-- applies the role-based check so legacy rows cannot create a session.
ALTER TABLE "AdminUser"
ADD CONSTRAINT "AdminUser_privileged_mfa_enforced_check"
CHECK (
    "role" NOT IN ('SUPER_ADMIN', 'CONTENT_ADMIN', 'EDITOR', 'TRANSLATOR', 'SPONSOR_MANAGER', 'ANALYST')
    OR "mfaEnforced" = true
)
NOT VALID;
