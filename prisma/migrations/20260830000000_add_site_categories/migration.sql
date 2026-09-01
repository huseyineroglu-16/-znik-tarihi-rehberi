-- CreateTable
CREATE TABLE "site_categories" (
    "id" TEXT NOT NULL,
    "cityId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "icon" TEXT NOT NULL,
    "customIconUrl" TEXT,
    "customIconChecksum" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "site_categories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "site_categories_cityId_idx" ON "site_categories"("cityId");

-- CreateIndex
CREATE UNIQUE INDEX "site_categories_cityId_slug_key" ON "site_categories"("cityId", "slug");

-- AddForeignKey
ALTER TABLE "site_categories" ADD CONSTRAINT "site_categories_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE RESTRICT ON UPDATE CASCADE;