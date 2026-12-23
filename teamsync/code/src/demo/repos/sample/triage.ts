import { day, file, sampleRepo, COMMON_LABELS } from './helpers';

/** Support Triage Playbook: routing tickets within an hour (date changelogs). */
export const supportTriage = sampleRepo(
  'support-triage-playbook',
  'Rules for routing support tickets to the right person within one hour.',
  [
    file(
      'README.md',
      `# Support Triage Playbook

How a ticket gets to the right person within one hour.

- The rules: [[routing-rules]]
- Who is on call: [[on-call]]
- Ticket types: [[ticket-types]]
`,
    ),
    file(
      'docs/playbook/routing-rules.md',
      `# Routing rules

1. Billing questions go to whoever is on call for billing.
2. App crashes go to the on-call engineer ([[on-call]]).
3. Everything else goes to the support queue.

Types are defined in [[ticket-types]].
`,
    ),
    file(
      'docs/playbook/on-call.md',
      `# On call

One engineer a week, Monday to Monday. Handover notes in the support channel.

Escalation follows the [[routing-rules]].
`,
    ),
    file(
      'docs/playbook/ticket-types.md',
      `# Ticket types

- **Billing**: invoices, refunds, plan changes
- **Crash**: the app closed or froze
- **How-to**: questions about using the product

Used by the [[routing-rules]].
`,
    ),
    file(
      `.teamsync/changelog/${day(-30)}.md`,
      `## First version

- Three routing rules and the ticket types
`,
    ),
    file(
      'docs/architecture.md',
      `# How the playbook fits together

- [[ticket-types]] says what kind of ticket it is.
- [[routing-rules]] says who gets it.
- [[on-call]] covers nights and weekends.

Read them in that order when a ticket arrives.
`,
    ),
    file(
      'docs/development.md',
      `# Changing the playbook

1. Propose the change as a task and assign the support lead.
2. Try it for a week before writing it here.
3. Update [[routing-rules]] and tell the team at the weekly sync.
`,
    ),
  ],
  [
    {
      n: 1, title: 'Write the first routing rules', by: 'sana', to: ['sana'], labels: ['docs'], opened: -45, closed: -30,
      text: 'Three rules that cover nine tickets out of ten.',
      estimate: { value: 3, unit: 'days' }, actual: { value: 4, unit: 'days' },
    },
    {
      n: 2, title: 'On-call schedule for crashes', by: 'sana', to: ['ada'], labels: ['chore'], opened: -25,
      text: 'A weekly schedule and a handover template.',
      estimate: { value: 1, unit: 'days' }, due: -5,
      comments: [['ada', 30, 'I’ll take the first week.']],
    },
    {
      n: 3, title: 'Measure time to first response', by: 'sana', to: ['visitor'], labels: ['research'], opened: -20,
      text: 'Pull last month’s tickets and report the median and the 90th percentile.',
      estimate: { low: 2, high: 4, unit: 'hours' }, due: 6,
    },
    {
      n: 4, title: 'Auto-tag billing tickets', by: 'jonah', labels: ['feature'], opened: -18, closed: -16, notPlanned: true,
      text: 'Tag by keywords in the subject.',
      comments: [['sana', 40, 'Too many false matches in the trial. Staying manual.']],
    },
    {
      n: 5, title: 'Routing rules, second version', by: 'sana', to: ['sana'], labels: ['docs'], opened: -23,
      text: 'Add the refund rule and the changes from the support leads.',
      estimate: { low: 2, high: 3, unit: 'days' }, due: 7, sub: [6, 7, 8], rollup: 'auto',
    },
    {
      n: 6, title: 'Refund requests go to the billing rotation', by: 'ada', to: ['sana'], labels: ['docs'], opened: -22, closed: -22,
      text: 'Anything that mentions a refund skips the support queue.',
      estimate: { value: 1, unit: 'hours' }, actual: { value: 1, unit: 'hours' },
    },
    {
      n: 7, title: 'Review the rules with the support leads', by: 'sana', to: ['sana'], labels: ['chore'], opened: -22,
      text: 'Walk the leads through a week of real tickets and collect their changes.',
      estimate: { value: 2, unit: 'hours' }, due: -3,
    },
    {
      n: 8, title: 'Add refunds to the ticket types', by: 'ada', to: ['sana'], labels: ['docs'], opened: -22,
      text: 'Refunds are billing tickets, but they skip the queue.',
      estimate: { value: 1, unit: 'hours' }, due: 7,
    },
    {
      n: 9, title: 'Saved replies for the top ten questions', by: 'sana', to: ['sana'], labels: ['docs'], opened: -24,
      text: 'One saved reply for each of the ten most common questions.',
      estimate: { low: 2, high: 3, unit: 'days' }, due: 14, sub: [10, 11, 12], rollup: 'auto',
    },
    {
      n: 10, title: 'Find the top ten questions', by: 'sana', to: ['sana'], labels: ['research'], opened: -24,
      text: 'Group last month’s tickets by question and pick the ten most common.',
      estimate: { value: 3, unit: 'hours' }, due: 4,
    },
    {
      n: 11, title: 'Saved replies for billing questions', by: 'sana', to: ['ada'], labels: ['docs'], opened: -24,
      text: 'Invoices, refunds and plan changes.',
      estimate: { value: 4, unit: 'hours' }, due: 10,
    },
    {
      n: 12, title: 'Saved replies for how-to questions', by: 'sana', to: ['visitor'], labels: ['docs'], opened: -24,
      text: 'Link each reply to the help center page that answers it.',
      estimate: { value: 4, unit: 'hours' }, due: 14,
    },
  ],
  COMMON_LABELS,
);
