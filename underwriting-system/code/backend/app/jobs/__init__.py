"""DB-backed parse-job queue (D-07): SKIP-LOCKED claim loop + per-job runner.

The parse_job row IS the queue (no Redis/Celery in Phase 10). ``claim`` atomically leases a
job (FOR UPDATE SKIP LOCKED + visibility timeout + zombie reclaim, RESEARCH Pattern 1);
``runner.process_job`` orchestrates Tier-0 -> parse (subprocess) -> normalize -> idempotent
persist for one claimed job.
"""
