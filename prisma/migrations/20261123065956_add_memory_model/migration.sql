-- CreateEnum
CREATE TYPE "public"."MemoryType" AS ENUM ('FACT', 'EVENT', 'DECISION', 'PREFERENCE', 'GOAL');

-- CreateEnum
CREATE TYPE "public"."MemoryStatus" AS ENUM ('ACTIVE', 'SUPERSEDED', 'RETRACTED');

-- CreateTable
CREATE TABLE "public"."Memory" (
    "id" TEXT NOT NULL,
    "type" "public"."MemoryType" NOT NULL,
    "status" "public"."MemoryStatus" NOT NULL DEFAULT 'ACTIVE',
    "content" TEXT NOT NULL,
    "sourceQuote" TEXT,
    "temporalText" TEXT,
    "occurredAt" TIMESTAMP(3),
    "validFrom" TIMESTAMP(3),
    "validTo" TIMESTAMP(3),
    "confidence" DOUBLE PRECISION,
    "userId" TEXT NOT NULL,
    "sourceMessageId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Memory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Memory_userId_status_createdAt_idx" ON "public"."Memory"("userId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Memory_userId_type_createdAt_idx" ON "public"."Memory"("userId", "type", "createdAt");

-- CreateIndex
CREATE INDEX "Memory_occurredAt_idx" ON "public"."Memory"("occurredAt");

-- CreateIndex
CREATE INDEX "Memory_sourceMessageId_idx" ON "public"."Memory"("sourceMessageId");

-- AddForeignKey
ALTER TABLE "public"."Memory" ADD CONSTRAINT "Memory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Memory" ADD CONSTRAINT "Memory_sourceMessageId_fkey" FOREIGN KEY ("sourceMessageId") REFERENCES "public"."Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
