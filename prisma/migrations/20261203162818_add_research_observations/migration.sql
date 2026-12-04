-- CreateEnum
CREATE TYPE "public"."ObservationCategory" AS ENUM ('PRICE', 'FEATURE', 'RELEASE', 'LIMIT', 'POLICY', 'OTHER');

-- CreateTable
CREATE TABLE "public"."ResearchObservation" (
    "id" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "category" "public"."ObservationCategory" NOT NULL,
    "attribute" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "numericValue" DECIMAL(18,6),
    "currency" TEXT,
    "unit" TEXT,
    "plan" TEXT,
    "conditions" TEXT,
    "details" JSONB,
    "evidenceQuote" TEXT NOT NULL,
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sourceId" TEXT NOT NULL,

    CONSTRAINT "ResearchObservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ResearchObservation_sourceId_idx" ON "public"."ResearchObservation"("sourceId");

-- CreateIndex
CREATE INDEX "ResearchObservation_entity_category_attribute_observedAt_idx" ON "public"."ResearchObservation"("entity", "category", "attribute", "observedAt");

-- AddForeignKey
ALTER TABLE "public"."ResearchObservation" ADD CONSTRAINT "ResearchObservation_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "public"."Source"("id") ON DELETE CASCADE ON UPDATE CASCADE;
