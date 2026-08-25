-- Store checksums for every independently uploaded media object.
ALTER TABLE "SiteModel"
  ADD COLUMN "modelFileChecksum" TEXT,
  ADD COLUMN "lowModelFileChecksum" TEXT,
  ADD COLUMN "posterFileChecksum" TEXT;

ALTER TABLE "MapModel3D"
  ADD COLUMN "modelFileChecksum" TEXT,
  ADD COLUMN "lowModelFileChecksum" TEXT,
  ADD COLUMN "posterFileChecksum" TEXT;

-- Preserve the already-recorded main-file checksum for existing rows. The
-- secondary checksums remain nullable because their historical bytes are not
-- available to re-hash during a schema migration.
UPDATE "SiteModel"
SET "modelFileChecksum" = "fileChecksum"
WHERE "modelFileChecksum" IS NULL AND "fileChecksum" IS NOT NULL;

UPDATE "MapModel3D"
SET "modelFileChecksum" = "fileChecksum"
WHERE "modelFileChecksum" IS NULL AND "fileChecksum" IS NOT NULL;
