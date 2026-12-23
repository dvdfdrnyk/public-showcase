-- CreateTable
CREATE TABLE "org" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "org_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_user" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_event" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deal" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "legal_name" TEXT NOT NULL,
    "dba" TEXT,
    "ein" TEXT,
    "naics" TEXT,
    "state" TEXT,
    "time_in_business_months" INTEGER,
    "entity_type" TEXT,
    "merchant_info" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Processing',
    "consent_artifact_id" TEXT,
    "assigned_rep_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "deal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deal_file" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "file_type" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "original_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deal_file_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parse_job" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "deal_file_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "visible_at" TIMESTAMP(3),
    "worker_id" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER,
    "resource_proxy" JSONB,
    "warnings" JSONB,
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parse_job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statement" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "deal_file_id" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "beginning_balance" DECIMAL(65,30) NOT NULL,
    "ending_balance_stated" DECIMAL(65,30) NOT NULL,
    "bank_guess" TEXT,
    "is_scanned" BOOLEAN NOT NULL,
    "parse_metadata" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "statement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statement_txn" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "statement_id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "type" TEXT NOT NULL,
    "raw_description" TEXT NOT NULL,
    "amount" DECIMAL(65,30) NOT NULL,
    "direction" TEXT NOT NULL,
    "balance_after" DECIMAL(65,30),
    "external_id" TEXT,
    "ach_company_id" TEXT,

    CONSTRAINT "statement_txn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recon_result" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "statement_id" TEXT NOT NULL,
    "computed_closing" DECIMAL(65,30) NOT NULL,
    "stated_closing" DECIMAL(65,30) NOT NULL,
    "delta" DECIMAL(65,30) NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "inputs" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recon_result_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scrub_metric" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "inputs" JSONB NOT NULL,

    CONSTRAINT "scrub_metric_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "detected_position" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "funder_guess" TEXT NOT NULL,
    "cadence" TEXT NOT NULL,
    "estimated_payment" DECIMAL(65,30),
    "estimated_burden" DECIMAL(65,30),
    "evidence" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'detected',

    CONSTRAINT "detected_position_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lender" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "lender_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lender_criteria_version" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "lender_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "effective_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "criteria" JSONB NOT NULL,
    "weights" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lender_criteria_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_run" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "criteria_snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_result" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "match_run_id" TEXT NOT NULL,
    "lender_id" TEXT NOT NULL,
    "criteria_version_id" TEXT NOT NULL,
    "qualified" BOOLEAN NOT NULL,
    "fit_score" INTEGER,
    "per_criterion" JSONB NOT NULL,
    "knockout_reason" TEXT,

    CONSTRAINT "match_result_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submission_package" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "contents_hash" TEXT NOT NULL,
    "package_path" TEXT,
    "summary_path" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "submission_package_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "send_record" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "package_id" TEXT NOT NULL,
    "lender_id" TEXT NOT NULL,
    "recipients" JSONB NOT NULL,
    "contents_hash" TEXT NOT NULL,
    "email_body" TEXT NOT NULL,
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "send_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offer" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "deal_id" TEXT NOT NULL,
    "lender_id" TEXT NOT NULL,
    "response_type" TEXT NOT NULL,
    "decline_reason" TEXT,
    "amount" DECIMAL(65,30),
    "factor_rate" DECIMAL(65,30),
    "term_months" INTEGER,
    "payment_cadence" TEXT,
    "logged_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "offer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "funder_signature" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "ach_company_id" TEXT,
    "name_pattern" TEXT,
    "funder_name" TEXT NOT NULL,
    "test_only" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "funder_signature_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_user_email_key" ON "app_user"("email");

-- CreateIndex
CREATE INDEX "app_user_org_id_idx" ON "app_user"("org_id");

-- CreateIndex
CREATE INDEX "audit_event_org_id_idx" ON "audit_event"("org_id");

-- CreateIndex
CREATE INDEX "deal_org_id_idx" ON "deal"("org_id");

-- CreateIndex
CREATE INDEX "deal_file_org_id_idx" ON "deal_file"("org_id");

-- CreateIndex
CREATE INDEX "deal_file_deal_id_idx" ON "deal_file"("deal_id");

-- CreateIndex
CREATE INDEX "parse_job_org_id_idx" ON "parse_job"("org_id");

-- CreateIndex
CREATE INDEX "parse_job_status_visible_at_idx" ON "parse_job"("status", "visible_at");

-- CreateIndex
CREATE INDEX "statement_org_id_idx" ON "statement"("org_id");

-- CreateIndex
CREATE INDEX "statement_deal_id_idx" ON "statement"("deal_id");

-- CreateIndex
CREATE INDEX "statement_txn_org_id_idx" ON "statement_txn"("org_id");

-- CreateIndex
CREATE INDEX "statement_txn_statement_id_idx" ON "statement_txn"("statement_id");

-- CreateIndex
CREATE INDEX "recon_result_org_id_idx" ON "recon_result"("org_id");

-- CreateIndex
CREATE INDEX "recon_result_deal_id_idx" ON "recon_result"("deal_id");

-- CreateIndex
CREATE INDEX "scrub_metric_org_id_idx" ON "scrub_metric"("org_id");

-- CreateIndex
CREATE INDEX "scrub_metric_deal_id_idx" ON "scrub_metric"("deal_id");

-- CreateIndex
CREATE INDEX "detected_position_org_id_idx" ON "detected_position"("org_id");

-- CreateIndex
CREATE INDEX "detected_position_deal_id_idx" ON "detected_position"("deal_id");

-- CreateIndex
CREATE INDEX "lender_org_id_idx" ON "lender"("org_id");

-- CreateIndex
CREATE INDEX "lender_criteria_version_org_id_idx" ON "lender_criteria_version"("org_id");

-- CreateIndex
CREATE INDEX "lender_criteria_version_lender_id_effective_at_idx" ON "lender_criteria_version"("lender_id", "effective_at");

-- CreateIndex
CREATE INDEX "match_run_org_id_idx" ON "match_run"("org_id");

-- CreateIndex
CREATE INDEX "match_run_deal_id_idx" ON "match_run"("deal_id");

-- CreateIndex
CREATE INDEX "match_result_org_id_idx" ON "match_result"("org_id");

-- CreateIndex
CREATE INDEX "match_result_match_run_id_idx" ON "match_result"("match_run_id");

-- CreateIndex
CREATE INDEX "submission_package_org_id_idx" ON "submission_package"("org_id");

-- CreateIndex
CREATE INDEX "submission_package_deal_id_idx" ON "submission_package"("deal_id");

-- CreateIndex
CREATE INDEX "send_record_org_id_idx" ON "send_record"("org_id");

-- CreateIndex
CREATE INDEX "send_record_deal_id_idx" ON "send_record"("deal_id");

-- CreateIndex
CREATE INDEX "offer_org_id_idx" ON "offer"("org_id");

-- CreateIndex
CREATE INDEX "offer_deal_id_idx" ON "offer"("deal_id");

-- CreateIndex
CREATE INDEX "funder_signature_org_id_idx" ON "funder_signature"("org_id");
