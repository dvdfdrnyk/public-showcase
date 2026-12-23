import { file, sampleRepo, COMMON_LABELS } from './helpers';

/** Billing Service: invoicing moved out of the main app (version changelogs). */
export const billingService = sampleRepo(
  'billing-service',
  'Invoicing as its own service, with a job queue for PDFs and reminders.',
  [
    file(
      'README.md',
      `# Billing Service

Invoices, payment reminders and the monthly statement run, moved out of the main app.

- Why a queue: [[job-queue]]
- How invoices are numbered: [[invoice-numbering]]
- Running it locally: [[runbook]]
`,
    ),
    file(
      'docs/job-queue.md',
      `# Job queue

PDF rendering and reminder emails run as queued jobs so a slow render never holds up a request.

- Each job retries 3 times, then lands in the dead-letter list for a person to look at.
- The statement run at month end is one job per customer.

Numbers are assigned before a job is queued: see [[invoice-numbering]].
`,
    ),
    file(
      'docs/invoice-numbering.md',
      `# Invoice numbering

Numbers are \`INV-{year}-{sequence}\`, with no gaps within a year (an accounting rule).

A number is taken in the same transaction that saves the invoice, never in a [[job-queue|queued job]].
`,
    ),
    file(
      'docs/runbook.md',
      `# Runbook

1. \`make up\` starts the database and the queue.
2. \`make worker\` runs one worker.
3. The dead-letter list is at /admin/jobs?state=dead.

See [[job-queue]] for retry rules.
`,
    ),
    file(
      '.teamsync/changelog/v0.3.0.md',
      `## v0.3.0

### Added
- Queued PDF rendering
- Dead-letter list for failed jobs
`,
    ),
    file(
      '.teamsync/changelog/v0.4.0.md',
      `## v0.4.0

### Added
- Payment reminders on day 7 and day 14

### Known issue
- A payment that arrives during the run can still get a reminder. The fix is in progress.
`,
    ),
    file(
      'src/numbering.ts',
      `export function invoiceNumber(year: number, sequence: number): string {
  return \`INV-\${year}-\${String(sequence).padStart(5, '0')}\`;
}
`,
    ),
    file(
      'docs/architecture.md',
      `# Architecture

The billing service runs on its own, apart from the main app.

- Work arrives on a queue, so a slow payment provider never holds up the app: [[job-queue]]
- Invoice numbers come from one place, so there are no gaps or repeats: [[invoice-numbering]]
- The monthly statements are built from the same queue.
`,
    ),
    file(
      'docs/development.md',
      `# Development

Run the service and its queue locally with the steps in [[runbook]]. The tests live in \`tests/\` and run on every pull request.
`,
    ),
    file(
      'tests/numbering.test.ts',
      `import { invoiceNumber } from '../src/numbering';

test('pads the sequence to five digits', () => {
  expect(invoiceNumber(2026, 42)).toBe('INV-2026-00042');
});
`,
    ),
  ],
  [
    {
      n: 1, title: 'Move invoice generation to the queue worker', by: 'theo', to: ['theo'], labels: ['feature'], opened: -45, closed: -25,
      text: 'Render invoice PDFs in a worker. Requests return as soon as the invoice is saved.',
      estimate: { value: 1, unit: 'weeks' }, actual: { value: 6, unit: 'days' },
    },
    {
      n: 2, title: 'Payment reminders', by: 'ada', to: ['jonah', 'theo'], labels: ['feature'], opened: -28, closed: -3,
      text: 'Reminder emails on day 7 and day 14 after the due date, from the queue.',
      estimate: { low: 1, high: 2, unit: 'weeks' }, actual: { value: 2, unit: 'weeks' }, due: 6, sub: [3, 4], rollup: 'auto',
      comments: [['theo', 5, 'Templates are in the shared drive; wording approved by finance.']],
    },
    {
      n: 3, title: 'Reminder schedule job', by: 'jonah', to: ['jonah'], labels: ['feature'], opened: -26, closed: -12,
      text: 'A daily job that finds invoices 7 or 14 days overdue and queues a reminder.',
      estimate: { value: 3, unit: 'days' }, actual: { value: 4, unit: 'days' },
    },
    {
      n: 4, title: 'Skip reminders once a payment is recorded', by: 'theo', to: ['theo'], labels: ['bug'], opened: -11, closed: -3,
      text: 'A payment that arrives during the run must cancel the queued reminder.',
      estimate: { value: 1, unit: 'days' }, actual: { value: 1, unit: 'days' }, due: -2,
      comments: [['theo', 3, 'Reproduced with the test bank feed. Fix in progress.']],
    },
    {
      n: 5, title: 'Month-end statement run', by: 'ada', to: ['visitor'], labels: ['feature'], opened: -9,
      text: 'One statement per customer on the last working day, as one job each.',
      estimate: { low: 3, high: 5, unit: 'days' }, due: 12, sub: [17, 16], rollup: 'auto',
    },
    {
      n: 6, title: 'No gaps in invoice numbers', by: 'sana', to: ['jonah'], labels: ['bug'], opened: -20, closed: -14,
      text: 'A failed save skipped a number. Take the number in the saving transaction.',
      estimate: { value: 4, unit: 'hours' }, actual: { value: 6, unit: 'hours' },
      comments: [['ada', 2, 'Finance flagged INV-2026-00412 missing.']],
    },
    {
      n: 7, title: 'Dead-letter list for failed jobs', by: 'jonah', to: ['jonah'], labels: ['chore'], opened: -30, closed: -22,
      text: 'After 3 retries a job lands in a list someone can look at and re-run.',
      estimate: { value: 2, unit: 'days' }, actual: { value: 2, unit: 'days' },
    },
    {
      n: 8, title: 'Decide on the currency rounding rule', by: 'ada', labels: ['research', 'blocked'], opened: -5,
      text: 'Round per line or per invoice? Waiting on the accountant.',
      due: 2,
    },
    {
      n: 9, title: 'Proration for mid-cycle plan changes', by: 'theo', to: ['jonah'], labels: ['feature'], opened: -14, closed: -1,
      text: 'Charge or credit the difference when a customer changes plan in the middle of a billing cycle.',
      estimate: { low: 1, high: 2, unit: 'weeks' }, actual: { value: 2, unit: 'weeks' }, due: 9, sub: [10, 11, 12], rollup: 'auto',
      comments: [['jonah', 2, 'Taking this while Theo builds the worker.']],
    },
    {
      n: 10, title: 'Prorate upgrades mid-cycle', by: 'jonah', to: ['jonah'], labels: ['feature'], opened: -13, closed: -7,
      text: 'Charge for the rest of the cycle at the new price.',
      estimate: { value: 2, unit: 'days' }, actual: { value: 2, unit: 'days' },
    },
    {
      n: 11, title: 'Prorate downgrades mid-cycle', by: 'jonah', to: ['jonah'], labels: ['feature'], opened: -13, closed: -1,
      text: 'Credit the unused days on the next invoice.',
      estimate: { value: 2, unit: 'days' }, actual: { value: 3, unit: 'days' },
      comments: [['theo', 290, 'Checked against three real plan changes from last month. Matches.']],
    },
    {
      n: 12, title: 'Credit notes for refunds', by: 'sana', to: ['jonah'], labels: ['feature'], opened: -6, closed: -2,
      text: 'A credit note with its own number for every refund, linked to the original invoice.',
      estimate: { value: 3, unit: 'days' }, actual: { value: 3, unit: 'days' }, due: 9,
    },
    {
      n: 13, title: 'Annual invoicing', by: 'sana', to: ['theo'], labels: ['feature'], opened: -5,
      text: 'Two team-plan customers want one invoice a year for their finance teams.',
      estimate: { low: 1, high: 2, unit: 'weeks' }, due: 30, sub: [14, 15], rollup: 'auto',
      comments: [['theo', 3, 'Milestone three. Once proration is done it is mostly a new schedule type.']],
    },
    {
      n: 14, title: 'Yearly invoice schedule', by: 'theo', to: ['theo'], labels: ['feature'], opened: -4,
      text: 'One invoice a year on the plan start date, from the same queue.',
      estimate: { value: 4, unit: 'days' }, due: 24,
    },
    {
      n: 15, title: 'Switch a plan from monthly to annual', by: 'theo', to: ['jonah'], labels: ['feature'], opened: -4,
      text: 'Prorate the rest of the current month, then start the yearly schedule.',
      estimate: { value: 2, unit: 'days' }, due: 28,
    },
    {
      n: 16, title: 'Load test a month-end run', by: 'theo', to: ['theo'], labels: ['chore'], opened: -9,
      text: 'Queue one statement per customer on a copy of last month’s data and time the run.',
      estimate: { value: 2, unit: 'days' }, due: 10,
    },
    {
      n: 17, title: 'Find the last working day of the month', by: 'ada', to: ['visitor'], labels: ['feature'], opened: -9, closed: -4,
      text: 'Skip weekends and the public holidays in the billing calendar.',
      estimate: { value: 4, unit: 'hours' }, actual: { value: 4, unit: 'hours' }, due: 8,
    },
  ],
  COMMON_LABELS,
);
