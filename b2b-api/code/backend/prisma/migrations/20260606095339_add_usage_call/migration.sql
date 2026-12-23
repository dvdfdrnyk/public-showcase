-- CreateTable
CREATE TABLE "usage_calls" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "api_key_id" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "simulated_cost_usd" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "usage_calls_account_id_idx" ON "usage_calls"("account_id");
