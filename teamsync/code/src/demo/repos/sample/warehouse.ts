import { file, sampleRepo, COMMON_LABELS } from './helpers';

/** Warehouse Migration: reporting off the production database (version changelogs). */
export const warehouseMigration = sampleRepo(
  'warehouse-migration',
  'Move reporting off the production database into a data warehouse.',
  [
    file(
      'README.md',
      `# Warehouse Migration

Reports run against the production database today and slow it down at month end.

- Plan: [[migration-plan]]
- Table by table: [[table-map]]
- Nightly load: [[nightly-load]]
`,
    ),
    file(
      'docs/migration-plan.md',
      `# Migration plan

1. Copy the reporting tables nightly ([[nightly-load]]).
2. Point one report at a time at the warehouse.
3. Turn off reporting access to production.

Progress per table: [[table-map]].
`,
    ),
    file(
      'docs/table-map.md',
      `# Table map

| Production table | Warehouse table | Status |
|---|---|---|
| jobs | fact_jobs | loaded |
| invoices | fact_invoices | loaded |
| technicians | dim_technician | loading |
| parts | dim_part | not started |

Loaded by the [[nightly-load]].
`,
    ),
    file(
      'docs/nightly-load.md',
      `# Nightly load

Runs at 02:00 UTC from a read replica, never from the primary.

Each table loads incrementally by \`updated_at\`. See [[table-map]] for coverage.
`,
    ),
    file(
      '.teamsync/changelog/v0.1.0.md',
      `## v0.1.0

### Added
- Nightly load for jobs and invoices
`,
    ),
    file(
      '.teamsync/changelog/v0.2.0.md',
      `## v0.2.0

### Added
- Technicians dimension (in progress)

### Changed
- Load reads from the replica instead of the primary
`,
    ),
    file(
      'src/sql/fact_jobs.sql',
      `-- Incremental load for fact_jobs. >= also takes rows updated in the same
-- second as the last load; jobs already loaded are skipped.
INSERT INTO fact_jobs (job_id, technician_id, finished_at, minutes)
SELECT id, technician_id, finished_at, minutes
FROM jobs
WHERE updated_at >= :last_load
  AND id NOT IN (SELECT job_id FROM fact_jobs);
`,
    ),
    file(
      'docs/architecture.md',
      `# Architecture

Reports move from the production database to a separate warehouse.

- A nightly job copies the day's changes: [[nightly-load]]
- Each production table maps to a warehouse table: [[table-map]]
- The SQL for each load lives in \`src/sql\`.

The order of the move is in [[migration-plan]].
`,
    ),
    file(
      'docs/development.md',
      `# Development

Run a load against the staging copy before changing it in production. The checks in \`tests/\` compare row counts between the two databases.
`,
    ),
    file(
      'tests/row_counts.sql',
      `-- The warehouse must hold every finished job from production.
SELECT
  (SELECT COUNT(*) FROM jobs WHERE finished_at IS NOT NULL) AS production_jobs,
  (SELECT COUNT(*) FROM fact_jobs) AS warehouse_jobs;
`,
    ),
  ],
  [
    {
      n: 1, title: 'Nightly load from the read replica', by: 'theo', to: ['theo'], labels: ['feature'], opened: -50, closed: -30,
      text: 'Incremental copy of the reporting tables at 02:00 UTC.',
      estimate: { low: 1, high: 2, unit: 'weeks' }, actual: { value: 2, unit: 'weeks' },
      comments: [['theo', 100, 'First full run took 40 minutes; incremental runs about 3.']],
    },
    {
      n: 2, title: 'Load the remaining dimensions', by: 'theo', to: ['theo', 'visitor'], labels: ['feature'], opened: -15,
      text: 'Technicians and parts, then the customer dimension.',
      estimate: { low: 1, high: 2, unit: 'weeks' }, due: 8, sub: [3, 4], rollup: 'auto',
    },
    {
      n: 3, title: 'Technicians dimension', by: 'theo', to: ['theo'], labels: ['feature'], opened: -12,
      text: 'One row per technician with skills as an array.',
      estimate: { value: 3, unit: 'days' }, due: 2,
    },
    {
      n: 4, title: 'Parts dimension', by: 'theo', to: ['visitor'], labels: ['feature'], opened: -12,
      text: 'Part numbers and suppliers.',
      estimate: { value: 2, unit: 'days' }, due: 7,
    },
    {
      n: 5, title: 'Revenue by region report on the warehouse', by: 'ada', to: ['theo'], labels: ['feature'], opened: -8, closed: -1,
      text: 'Reads fact_invoices. Compare totals with production for one month before switching.',
      estimate: { value: 2, unit: 'days' }, actual: { value: 2, unit: 'days' },
      comments: [['theo', 150, 'Totals match production for last month.']],
    },
    {
      n: 6, title: 'Load skipped rows updated in the same second', by: 'jonah', to: ['theo'], labels: ['bug'], opened: -6, closed: -2,
      text: 'Use updated_at >= last load and dedupe, not >.',
      estimate: { value: 3, unit: 'hours' }, actual: { value: 4, unit: 'hours' },
      comments: [['theo', 8, 'Found 12 missing jobs from last Tuesday. Fixed and backfilled.']],
    },
    {
      n: 7, title: 'Turn off reporting access to production', by: 'ada', labels: ['chore', 'blocked'], opened: -40,
      text: 'Last step, once every report reads from the warehouse.',
      due: 45,
    },
    {
      n: 8, title: 'Rebuild the four main reports', by: 'theo', to: ['theo'], labels: ['feature'], opened: -20,
      text: 'Jobs completed per week, revenue by region, technician utilization and overdue invoices, all on the warehouse.',
      estimate: { low: 1, high: 2, unit: 'weeks' }, due: 12, sub: [9, 5, 10, 11], rollup: 'auto',
    },
    {
      n: 9, title: 'Jobs completed per week report', by: 'theo', to: ['theo'], labels: ['feature'], opened: -20, closed: -9,
      text: 'Reads fact_jobs. Numbers must match production for the last quarter.',
      estimate: { value: 2, unit: 'days' }, actual: { value: 2, unit: 'days' },
    },
    {
      n: 10, title: 'Technician utilization report', by: 'theo', to: ['theo'], labels: ['feature', 'blocked'], opened: -20,
      text: 'Waits for the technicians dimension.',
      estimate: { value: 3, unit: 'days' }, due: 12,
    },
    {
      n: 11, title: 'Overdue invoices report', by: 'theo', to: ['jonah'], labels: ['feature'], opened: -12, closed: -1,
      text: 'Reads fact_invoices. Check it against the billing service’s overdue list.',
      estimate: { value: 2, unit: 'days' }, actual: { value: 2, unit: 'days' }, due: 6,
      comments: [['jonah', 200, 'Query done. The totals are two invoices apart; looking into it.']],
    },
    {
      n: 12, title: 'Two-week side-by-side comparison', by: 'theo', to: ['theo'], labels: ['chore'], opened: -4,
      text: 'Both sources run side by side for two weeks before the reporting page switches.',
      estimate: { value: 2, unit: 'weeks' }, due: 20, sub: [13, 14], rollup: 'auto',
    },
    {
      n: 13, title: 'Daily diff of the four reports', by: 'theo', to: ['jonah'], labels: ['chore'], opened: -4,
      text: 'A morning check that lists any report whose totals differ between production and the warehouse.',
      estimate: { value: 1, unit: 'days' }, due: 16,
    },
    {
      n: 14, title: 'Finance sign-off on the numbers', by: 'theo', to: ['ada'], labels: ['chore'], opened: -4,
      text: 'Finance checks two weeks of side-by-side totals before the switch.',
      estimate: { value: 2, unit: 'hours' }, due: 20,
    },
    {
      n: 15, title: 'Backfill eighteen months of job events', by: 'theo', to: ['jonah'], labels: ['feature'], opened: -10, closed: -1,
      text: 'Load the job history from before the nightly load started, one month at a time from the replica.',
      estimate: { value: 3, unit: 'days' }, actual: { value: 4, unit: 'days' },
    },
  ],
  COMMON_LABELS,
);
