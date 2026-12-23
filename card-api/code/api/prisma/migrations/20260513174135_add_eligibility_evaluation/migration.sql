-- CreateTable
CREATE TABLE "eligibility_evaluations" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "evaluated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outcome" TEXT NOT NULL,
    "reason_codes" JSONB NOT NULL,
    "classified_positions_snapshot" JSONB NOT NULL,
    "engine_invoked" BOOLEAN NOT NULL,
    "refresh_trigger" TEXT NOT NULL,

    CONSTRAINT "eligibility_evaluations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "eligibility_evaluations_user_id_evaluated_at_idx" ON "eligibility_evaluations"("user_id", "evaluated_at" DESC);

-- AddForeignKey
ALTER TABLE "eligibility_evaluations" ADD CONSTRAINT "eligibility_evaluations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
