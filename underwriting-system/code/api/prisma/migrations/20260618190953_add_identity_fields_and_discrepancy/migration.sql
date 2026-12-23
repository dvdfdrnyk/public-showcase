-- AlterTable
ALTER TABLE "statement" ADD COLUMN     "ein" TEXT,
ADD COLUMN     "holder_address" TEXT,
ADD COLUMN     "holder_name" TEXT;

-- CreateTable
CREATE TABLE "discrepancy" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "check_name" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "compared_statement" TEXT,
    "compared_application" TEXT,
    "similarity" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'open',
    "resolution_reason" TEXT,
    "resolved_by" TEXT,
    "resolved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "discrepancy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "discrepancy_org_id_idx" ON "discrepancy"("org_id");

-- CreateIndex
CREATE INDEX "discrepancy_deal_id_idx" ON "discrepancy"("deal_id");
