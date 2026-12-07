-- CreateEnum
CREATE TYPE "public"."ResearchExtractionStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');

-- AlterTable
ALTER TABLE "public"."Source" ADD COLUMN     "attemptCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "extractionStatus" "public"."ResearchExtractionStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "startedAt" TIMESTAMP(3),
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "Source_extractionStatus_updatedAt_idx" ON "public"."Source"("extractionStatus", "updatedAt");
