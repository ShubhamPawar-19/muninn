ALTER TYPE "public"."ResearchStatus" ADD VALUE 'PARTIAL';

ALTER TABLE "public"."Source"
ADD COLUMN "citationId" TEXT;

CREATE UNIQUE INDEX "Source_researchRunId_citationId_key"
ON "public"."Source"("researchRunId", "citationId");