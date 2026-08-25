-- Persist the last accepted RFC 6238 time-step so replay protection is not
-- based only on the code hash (spec §6.2, §7.12).
ALTER TABLE "AdminUser"
ADD COLUMN "lastTotpTimeStep" INTEGER;

-- Preserve the monotonic replay boundary for existing records where possible.
-- lastTotpUsedAt is the server-side consumption time, so using its time-step
-- is conservative for the normal (current/previous) acceptance window.
UPDATE "AdminUser"
SET "lastTotpTimeStep" = FLOOR(
    EXTRACT(EPOCH FROM COALESCE("lastTotpUsedAt", CURRENT_TIMESTAMP)) / 30
)::INTEGER
WHERE "lastTotpTimeStep" IS NULL
  AND "lastTotpCodeHash" IS NOT NULL;

ALTER TABLE "AdminUser"
ADD CONSTRAINT "AdminUser_lastTotpTimeStep_nonnegative_check"
CHECK ("lastTotpTimeStep" IS NULL OR "lastTotpTimeStep" >= 0);
