-- AuditLog is append-only at the runtime database privilege boundary
-- (spec §7.12, §17.3). This migration deliberately targets the fixed
-- app_runtime role; DATABASE_APP_ROLE must be set to app_runtime in the
-- server-only deployment contract.
--
-- The migration/direct role remains the owner so it can apply future schema
-- migrations. It MUST NOT be used by the application runtime: PostgreSQL
-- owners and superusers can bypass table grants and therefore can still
-- UPDATE/DELETE this table. See docs/architecture.md for the role model.

REVOKE ALL PRIVILEGES ON TABLE "AuditLog" FROM PUBLIC;
REVOKE UPDATE, DELETE ON TABLE "AuditLog" FROM PUBLIC;

-- Fail closed rather than silently granting to a missing or mistyped role.
-- Provision app_runtime as a non-owner, non-superuser LOGIN role and use it
-- in DATABASE_URL; DIRECT_DATABASE_URL must belong to the migration owner.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime'
    ) THEN
        RAISE EXCEPTION
            'Required runtime role app_runtime is not provisioned; refusing AuditLog grants';
    END IF;
    IF EXISTS (
        SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime' AND rolsuper
    ) THEN
        RAISE EXCEPTION
            'Runtime role app_runtime must not be a PostgreSQL superuser';
    END IF;
    IF EXISTS (
        SELECT 1
        FROM pg_class c
        JOIN pg_roles r ON r.oid = c.relowner
        WHERE c.oid = '"AuditLog"'::regclass
          AND r.rolname = 'app_runtime'
    ) THEN
        RAISE EXCEPTION
            'Runtime role app_runtime must not own AuditLog';
    END IF;
END
$$;

-- TRUNCATE is also a destructive write and is not needed by writeAuditLog or
-- the read-only audit UI.
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "AuditLog" FROM "app_runtime";

GRANT INSERT, SELECT ON TABLE "AuditLog" TO "app_runtime";
