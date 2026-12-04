/*
  Warnings:

  - A unique constraint covering the columns `[messageId]` on the table `ResearchRun` will be added. If there are existing duplicate values, this will fail.

*/
-- DropIndex
DROP INDEX "public"."ResearchRun_messageId_idx";

-- CreateIndex
CREATE UNIQUE INDEX "ResearchRun_messageId_key" ON "public"."ResearchRun"("messageId");
