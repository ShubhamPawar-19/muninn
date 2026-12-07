-- CreateEnum
CREATE TYPE "public"."ResearchWebStatus" AS ENUM ('SUCCESS', 'PARTIAL', 'FAILED');

-- AlterTable
ALTER TABLE "public"."ResearchRun" ADD COLUMN     "recoveryScheduledAt" TIMESTAMP(3),
ADD COLUMN     "webStatus" "public"."ResearchWebStatus";
