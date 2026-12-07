-- CreateEnum
CREATE TYPE "public"."ResearchSourceKind" AS ENUM ('DISCOVERY', 'LIKELY_VENDOR_OWNED', 'UNVERIFIED');

-- AlterTable
ALTER TABLE "public"."Source" ADD COLUMN     "sourceKind" "public"."ResearchSourceKind" NOT NULL DEFAULT 'UNVERIFIED',
ADD COLUMN     "vendorName" TEXT;
