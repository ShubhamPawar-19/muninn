-- CreateEnum
CREATE TYPE "public"."MemoryExtractionStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "public"."MemoryExtraction" (
    "id" TEXT NOT NULL,
    "status" "public"."MemoryExtractionStatus" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "sourceMessageId" TEXT NOT NULL,

    CONSTRAINT "MemoryExtraction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MemoryExtraction_sourceMessageId_key" ON "public"."MemoryExtraction"("sourceMessageId");

-- CreateIndex
CREATE INDEX "MemoryExtraction_status_createdAt_idx" ON "public"."MemoryExtraction"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "public"."MemoryExtraction" ADD CONSTRAINT "MemoryExtraction_sourceMessageId_fkey" FOREIGN KEY ("sourceMessageId") REFERENCES "public"."Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
