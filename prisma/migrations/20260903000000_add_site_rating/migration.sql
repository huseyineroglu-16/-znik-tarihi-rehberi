-- CreateTable
CREATE TABLE "site_ratings" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "anonymousId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "site_ratings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "site_ratings_siteId_idx" ON "site_ratings"("siteId");

-- CreateIndex
CREATE INDEX "site_ratings_anonymousId_idx" ON "site_ratings"("anonymousId");

-- CreateIndex
CREATE UNIQUE INDEX "site_ratings_siteId_anonymousId_key" ON "site_ratings"("siteId", "anonymousId");

-- AddForeignKey
ALTER TABLE "site_ratings" ADD CONSTRAINT "site_ratings_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Add CHECK constraint for score range (1-5)
ALTER TABLE "site_ratings" ADD CONSTRAINT "site_ratings_score_check" CHECK (score >= 1 AND score <= 5);