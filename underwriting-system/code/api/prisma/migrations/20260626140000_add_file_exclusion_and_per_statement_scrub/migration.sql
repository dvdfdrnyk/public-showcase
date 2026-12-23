-- File-removal feature: soft-exclude a deal file + per-statement scrub.
-- Both columns are nullable + additive (no data loss on the existing demo book).

-- AlterTable: soft-exclude flag on a deal file (non-null => removed from the active list + excluded
-- from every deal aggregate; the row stays so removal is reversible).
ALTER TABLE "deal_file" ADD COLUMN "excluded_at" TIMESTAMP(3);

-- AlterTable: the statement a scrub metric was computed from, so the api can merge per-statement
-- scrub on the spot + drop a removed statement. Nullable for back-compat (pre-migration rows).
ALTER TABLE "scrub_metric" ADD COLUMN "statement_id" TEXT;

-- CreateIndex
CREATE INDEX "scrub_metric_statement_id_idx" ON "scrub_metric"("statement_id");
