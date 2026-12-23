-- CreateTable
CREATE TABLE "job_state" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "env" TEXT NOT NULL,
    "idempotency_key" TEXT,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "report_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),

    CONSTRAINT "job_state_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "job_state_account_id_env_idx" ON "job_state"("account_id", "env");

-- AddForeignKey
ALTER TABLE "job_state" ADD CONSTRAINT "job_state_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_state" ADD CONSTRAINT "job_state_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "reports"("id") ON DELETE SET NULL ON UPDATE CASCADE;
