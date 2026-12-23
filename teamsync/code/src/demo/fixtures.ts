/**
 * Fictional demo data: a five-person product team ("Harbor", a made-up field
 * service scheduling product), seven projects, threads with replies, todos,
 * changelogs and notifications. Every person, email and project here is
 * invented. Dates are stored as day offsets and turned into real dates at seed
 * time, so the demo always looks current.
 *
 * Used by `src/demo/seed.ts` (writes the data) and by the project page and
 * changelog route in demo mode (`getDemoChangelogs`, read from here at render
 * time because the real app reads changelogs from a checkout or from GitHub).
 */

import { sortChangelogEntries, type ChangelogEntry } from '@/jobs/utils/changelog-ingest';
import { DEMO_ACCOUNT_EMAIL, DEMO_VISITOR_NAME } from '@/lib/demo';

export type PersonKey = 'ada' | 'jonah' | 'mira' | 'theo' | 'sana' | 'visitor';
export type ProjectKey =
  | 'mobile'
  | 'billing'
  | 'onboarding'
  | 'apidocs'
  | 'warehouse'
  | 'triage'
  | 'tokens';

export interface DemoPerson {
  key: PersonKey;
  name: string;
  email: string;
  role: 'host' | 'member';
  tagColor: string;
  workingOnToday: ProjectKey[];
}

export const DEMO_PEOPLE: DemoPerson[] = [
  { key: 'ada', name: 'Ada Brightwater', email: 'ada@demo.teamsync.test', role: 'host', tagColor: '#10B981', workingOnToday: ['apidocs'] },
  { key: 'jonah', name: 'Jonah Vell', email: 'jonah@demo.teamsync.test', role: 'member', tagColor: '#3B82F6', workingOnToday: ['mobile', 'billing'] },
  { key: 'mira', name: 'Mira Okafor', email: 'mira@demo.teamsync.test', role: 'member', tagColor: '#F59E0B', workingOnToday: ['onboarding'] },
  { key: 'theo', name: 'Theo Marlowe', email: 'theo@demo.teamsync.test', role: 'member', tagColor: '#8B5CF6', workingOnToday: ['warehouse'] },
  { key: 'sana', name: 'Sana Quill', email: 'sana@demo.teamsync.test', role: 'member', tagColor: '#EC4899', workingOnToday: [] },
  // The account a demo visitor signs in as: a member, so admin screens stay hidden.
  // Its tagColor is only a fallback: each copy's seed draws the visitor its own
  // random color (v2.0.10 row 2c, demo/seed.ts).
  { key: 'visitor', name: DEMO_VISITOR_NAME, email: DEMO_ACCOUNT_EMAIL, role: 'member', tagColor: '#A39C8F', workingOnToday: [] },
];

/** Projects the visitor follows (drives the digest) and pins. */
export const VISITOR_FOLLOWS: ProjectKey[] = ['mobile', 'billing', 'onboarding', 'apidocs', 'warehouse'];
export const VISITOR_PINS: ProjectKey[] = ['mobile'];

/**
 * A task on a sample project's Tasks tab. The tab nests three levels and no
 * deeper: a top-level task, the groups under it (`children`, which have no
 * checkbox of their own) and the tasks in each group (`subtodos`). A top-level
 * task with flat `subtodos` is the two-level form.
 */
export interface DemoTodo {
  text: string;
  done?: boolean;
  subtodos?: Array<{ text: string; done?: boolean }>;
  children?: Array<{ text: string; subtodos: Array<{ text: string; done?: boolean }> }>;
}

export interface DemoProject {
  key: ProjectKey;
  title: string;
  slug: string;
  description: string;
  body: string;
  tags: Array<{ slug: string; label: string }>;
  trackingMode: 'auto' | 'manual' | 'hybrid';
  changelogMode: 'version' | 'date';
  createdBy: PersonKey;
  contributors: PersonKey[];
  /** Days since the project was created. */
  createdDaysAgo: number;
  /**
   * Activity profile for the heartbeat and sparkline graphs: how far back the
   * history runs, how busy it is (0 to 1), and how many recent days are quiet.
   */
  activity: { historyDays: number; busy: number; quietRecentDays: number } | null;
  todos: DemoTodo[];
}

const TAG = {
  mobile: { slug: 'mobile', label: 'mobile' },
  frontend: { slug: 'frontend', label: 'frontend' },
  backend: { slug: 'backend', label: 'backend' },
  payments: { slug: 'payments', label: 'payments' },
  design: { slug: 'design', label: 'design' },
  docs: { slug: 'docs', label: 'docs' },
  api: { slug: 'api', label: 'api' },
  data: { slug: 'data', label: 'data' },
  infrastructure: { slug: 'infrastructure', label: 'infrastructure' },
  operations: { slug: 'operations', label: 'operations' },
};

export const DEMO_PROJECTS: DemoProject[] = [
  {
    key: 'mobile',
    title: 'Harbor Mobile 2.0',
    slug: 'harbor-mobile-2',
    description: 'Rebuild of the technician app: offline job lists, photo capture and faster sync.',
    body: [
      '## Goal',
      'Technicians lose signal in basements and plant rooms. Version 2.0 keeps the day\'s jobs on the device and syncs when the connection returns.',
      '',
      '## Scope',
      '- Offline job list with conflict handling',
      '- Photo capture with on-device compression',
      '- Sync in the background instead of on app open',
      '',
      '## Not in this release',
      'Route optimization and the parts catalog stay in the web app for now.',
    ].join('\n'),
    tags: [TAG.frontend, TAG.mobile],
    trackingMode: 'hybrid',
    changelogMode: 'version',
    createdBy: 'jonah',
    contributors: ['jonah', 'mira', 'theo', 'visitor'],
    createdDaysAgo: 140,
    activity: { historyDays: 140, busy: 0.75, quietRecentDays: 0 },
    todos: [
      {
        text: 'Offline job list',
        children: [
          {
            text: 'Local job store',
            subtodos: [
              { text: 'Cache the day\'s jobs on login', done: true },
              { text: 'Include each job\'s parts list', done: true },
              { text: 'Keep finished jobs on the device for 7 days', done: true },
            ],
          },
          {
            text: 'Change queue',
            subtodos: [
              { text: 'Queue edits made while offline', done: true },
              { text: 'Replay queued edits in order after reconnecting', done: true },
              { text: 'Badge with the number of edits waiting to sync', done: true },
            ],
          },
          {
            text: 'Sync conflicts',
            subtodos: [
              { text: 'Send conflicting edits to the dispatcher', done: true },
              { text: 'Show a banner when a sync conflict needs a decision' },
              { text: 'Test with the office editing the same job' },
            ],
          },
        ],
      },
      {
        text: 'Photo capture',
        children: [
          {
            text: 'Camera screen',
            subtodos: [
              { text: 'Capture and preview', done: true },
              { text: 'Retake and delete', done: true },
              { text: 'Limit each job to 12 photos', done: true },
            ],
          },
          {
            text: 'Upload',
            subtodos: [
              { text: 'Resize to 1600 px on the phone', done: true },
              { text: 'Compress to under 500 KB', done: true },
              { text: 'Retry failed uploads in the background', done: true },
              { text: 'Show upload progress on the job card', done: true },
            ],
          },
        ],
      },
      {
        text: 'Background sync',
        children: [
          {
            text: 'When to sync',
            subtodos: [
              { text: 'Sync when the network comes back', done: true },
              { text: 'Sync every 15 minutes while the app is open', done: true },
              { text: 'Sync after the app is closed' },
            ],
          },
          {
            text: 'Battery and data',
            subtodos: [
              { text: 'Skip photo uploads on low battery', done: true },
              { text: 'Setting to upload photos over Wi-Fi only', done: true },
            ],
          },
        ],
      },
      {
        text: 'Job card',
        subtodos: [
          { text: 'Show access notes first (option B)', done: true },
          { text: 'Fix the crash when a job has no address', done: true },
          { text: 'Hide the map preview when a job has no address', done: true },
        ],
      },
      {
        text: 'Release 2.0',
        children: [
          {
            text: 'Beta with the north region crew',
            subtodos: [
              { text: 'Beta 1 to twelve technicians', done: true },
              { text: 'Beta 2 with queued edits replayed in order', done: true },
              { text: 'Collect notes from the crew', done: true },
            ],
          },
          {
            text: 'Beta 3 through the internal store',
            subtodos: [
              { text: 'Ship beta 3 to the crew leads' },
              { text: 'Collect notes for a week' },
            ],
          },
          {
            text: 'Release checklist',
            subtodos: [
              { text: 'Offline run-through on a phone in flight mode', done: true },
              { text: 'Queue and upload 20 photos on a slow network', done: true },
              { text: 'Write release notes for the app stores' },
            ],
          },
        ],
      },
      { text: 'Walkthrough for Friday\'s team demo' },
      { text: 'Revisit dark mode after launch' },
    ],
  },
  {
    key: 'billing',
    title: 'Billing Service',
    slug: 'billing-service',
    description: 'Move invoicing out of the main app into its own service with a job queue.',
    body: [
      '## Why',
      'Invoice runs at month end slow the whole app down. A separate service with a queue spreads the work and lets failed invoices retry on their own.',
      '',
      '## Milestones',
      '1. Queue worker for invoice generation',
      '2. Proration for mid-cycle plan changes',
      '3. Annual invoicing',
    ].join('\n'),
    tags: [TAG.backend, TAG.payments],
    trackingMode: 'manual',
    changelogMode: 'version',
    createdBy: 'theo',
    contributors: ['theo', 'jonah', 'sana'],
    createdDaysAgo: 95,
    activity: { historyDays: 95, busy: 0.6, quietRecentDays: 0 },
    todos: [
      {
        text: 'Invoice queue',
        children: [
          {
            text: 'Queue worker for invoice generation',
            subtodos: [
              { text: 'Render invoice PDFs in the worker', done: true },
              { text: 'Return as soon as the invoice is saved', done: true },
            ],
          },
          {
            text: 'Retry with backoff for failed invoices',
            subtodos: [
              { text: 'Three retries, then the dead-letter list', done: true },
              { text: 'Re-run a job from the dead-letter list', done: true },
            ],
          },
          {
            text: 'Move off the old invoice code',
            subtodos: [
              { text: 'Route new invoices through the worker behind a flag', done: true },
              { text: 'Move existing schedules after a clean month-end run', done: true },
              { text: 'Delete the old in-app invoice code', done: true },
            ],
          },
        ],
      },
      {
        text: 'Proration',
        subtodos: [
          { text: 'Upgrade mid-cycle', done: true },
          { text: 'Downgrade mid-cycle', done: true },
          { text: 'Credit notes for refunds', done: true },
        ],
      },
      {
        text: 'Payment reminders',
        children: [
          {
            text: 'Reminder schedule',
            subtodos: [
              { text: 'Daily job that finds overdue invoices', done: true },
              { text: 'Reminder on day 7', done: true },
              { text: 'Reminder on day 14', done: true },
            ],
          },
          {
            text: 'Skip reminders once a payment is recorded',
            subtodos: [
              { text: 'Reproduce with the test bank feed', done: true },
              { text: 'Cancel the queued reminder when a payment arrives', done: true },
              { text: 'Check against a month-end run', done: true },
            ],
          },
        ],
      },
      {
        text: 'Annual invoicing',
        children: [
          {
            text: 'Yearly schedule',
            subtodos: [
              { text: 'One invoice a year on the plan start date' },
              { text: 'Switch a plan from monthly to annual' },
            ],
          },
          {
            text: 'Customers who asked',
            subtodos: [
              { text: 'Tell both team-plan customers it is planned', done: true },
              { text: 'Share a sample annual invoice with their finance teams', done: true },
            ],
          },
        ],
      },
      {
        text: 'Month-end statement run',
        subtodos: [
          { text: 'One statement job per customer', done: true },
          { text: 'Run on the last working day', done: true },
          { text: 'Load test a month-end run' },
        ],
      },
      { text: 'No gaps in invoice numbers', done: true },
      { text: 'Decide on the currency rounding rule' },
    ],
  },
  {
    key: 'onboarding',
    title: 'Onboarding Redesign',
    slug: 'onboarding-redesign',
    description: 'A shorter first-run experience for new customers, based on five user interviews.',
    body: [
      '## What we heard',
      'New admins could not tell which setup steps were required. Three of five interviewees stopped before inviting their technicians.',
      '',
      '## Direction',
      'One checklist, four steps, and a sample job so the schedule is never empty on day one.',
    ].join('\n'),
    tags: [TAG.design, TAG.frontend],
    trackingMode: 'manual',
    changelogMode: 'date',
    createdBy: 'mira',
    contributors: ['mira', 'ada', 'visitor'],
    createdDaysAgo: 60,
    activity: { historyDays: 60, busy: 0.55, quietRecentDays: 0 },
    todos: [
      { text: 'Synthesize interview notes', done: true },
      { text: 'Drop the welcome video', done: true },
      {
        text: 'Welcome checklist',
        children: [
          {
            text: 'Design',
            subtodos: [
              { text: 'Wireframes', done: true },
              { text: 'High-fidelity mockups', done: true },
              { text: 'Feedback round on the mockups' },
            ],
          },
          {
            text: 'Copy',
            subtodos: [
              { text: 'One sentence per step', done: true },
              { text: 'Say that technicians get an email invite' },
              { text: 'Shorten step 3' },
              { text: 'Copy review' },
            ],
          },
          {
            text: 'Invite step',
            subtodos: [
              { text: 'A clear "later" link' },
              { text: 'Reminder card on the dashboard a day later' },
            ],
          },
        ],
      },
      {
        text: 'Sample job on first login',
        subtodos: [
          { text: 'A filled-in sample job', done: true },
          { text: 'Click through it before creating a real job', done: true },
          { text: 'Remove the sample once a real job exists' },
        ],
      },
      {
        text: 'Usability test with three new admins',
        children: [
          {
            text: 'Preparation',
            subtodos: [
              { text: 'Task script for the sessions', done: true },
              { text: 'Recruit three admins who signed up this month' },
              { text: 'Clickable prototype of the four steps' },
            ],
          },
          {
            text: 'Sessions',
            subtodos: [
              { text: 'Three 30-minute sessions' },
              { text: 'Write up what to change' },
            ],
          },
        ],
      },
      {
        text: 'Onboarding dashboard',
        subtodos: [
          { text: 'Time to first finished job' },
          { text: 'Week-one invites by sign-up cohort' },
        ],
      },
    ],
  },
  {
    key: 'apidocs',
    title: 'Public API Docs',
    slug: 'public-api-docs',
    description: 'Reference and guides for the customer-facing REST API.',
    body: [
      '## Audience',
      'Customers who connect Harbor to their own dispatch or accounting tools.',
      '',
      '## Structure',
      '- Getting started and authentication',
      '- Reference for jobs, technicians and invoices',
      '- Webhooks',
    ].join('\n'),
    tags: [TAG.api, TAG.docs],
    trackingMode: 'manual',
    changelogMode: 'date',
    createdBy: 'ada',
    contributors: ['ada', 'theo'],
    createdDaysAgo: 45,
    activity: { historyDays: 45, busy: 0.45, quietRecentDays: 0 },
    todos: [
      { text: 'Agree on the docs site structure', done: true },
      {
        text: 'Guides',
        children: [
          {
            text: 'Getting started guide',
            subtodos: [
              { text: 'From API key to the first request', done: true },
              { text: 'List today\'s jobs as the first example', done: true },
            ],
          },
          {
            text: 'Authentication guide',
            subtodos: [
              { text: 'Read-only and read-write keys', done: true },
              { text: 'Token refresh example', done: true },
              { text: 'Rate limits per key', done: true },
            ],
          },
          {
            text: 'Pagination guide',
            subtodos: [
              { text: 'Explain cursor pagination', done: true },
              { text: 'Worked example across three pages', done: true },
            ],
          },
        ],
      },
      {
        text: 'Endpoint reference',
        children: [
          {
            text: 'Jobs',
            subtodos: [
              { text: 'List jobs for a day', done: true },
              { text: 'Create a job', done: true },
              { text: 'Request examples', done: true },
            ],
          },
          {
            text: 'Technicians',
            subtodos: [
              { text: 'List technicians and their skills', done: true },
              { text: 'Request examples', done: true },
            ],
          },
          {
            text: 'Invoices',
            subtodos: [
              { text: 'List invoices', done: true },
              { text: 'Invoice statuses', done: true },
              { text: 'Request examples', done: true },
            ],
          },
          {
            text: 'Errors and limits',
            subtodos: [
              { text: 'Error table', done: true },
              { text: 'Fix the Retry-After example (seconds, not milliseconds)', done: true },
            ],
          },
        ],
      },
      {
        text: 'Webhooks guide',
        subtodos: [
          { text: 'Verify the signing header' },
          { text: 'Retries and delivery order', done: true },
          { text: 'Example receiver', done: true },
        ],
      },
      { text: 'Search box for the docs site' },
    ],
  },
  {
    key: 'warehouse',
    title: 'Warehouse Migration',
    slug: 'warehouse-migration',
    description: 'Move reporting off the production database into a data warehouse.',
    body: [
      '## Plan',
      'Copy job and invoice events into the warehouse nightly, rebuild the four main reports on top of it, then switch the reporting page over.',
      '',
      '## Cutover',
      'Both sources run side by side for two weeks so the numbers can be compared before the switch.',
    ].join('\n'),
    tags: [TAG.data, TAG.infrastructure],
    trackingMode: 'auto',
    changelogMode: 'version',
    createdBy: 'theo',
    contributors: ['theo', 'jonah'],
    createdDaysAgo: 300,
    activity: { historyDays: 300, busy: 0.4, quietRecentDays: 0 },
    todos: [
      {
        text: 'Nightly load',
        children: [
          {
            text: 'Event exports',
            subtodos: [
              { text: 'Nightly export of job events', done: true },
              { text: 'Nightly export of invoice events', done: true },
              { text: 'Read from the replica, not the primary', done: true },
            ],
          },
          {
            text: 'Technicians dimension',
            subtodos: [
              { text: 'One row per technician', done: true },
              { text: 'Skills as an array' },
            ],
          },
          {
            text: 'Other dimensions',
            subtodos: [
              { text: 'Parts' },
              { text: 'Customers' },
            ],
          },
          {
            text: 'Fixes',
            subtodos: [
              { text: 'Load rows updated in the same second', done: true },
              { text: 'Backfill the 12 missing jobs', done: true },
            ],
          },
        ],
      },
      {
        text: 'Backfill historical events',
        subtodos: [
          { text: 'Eighteen months of job events', done: true },
          { text: 'Compare row counts with production', done: true },
          { text: 'Invoice events for the same period', done: true },
        ],
      },
      {
        text: 'Rebuild reports',
        children: [
          {
            text: 'Jobs completed per week',
            subtodos: [
              { text: 'Query on fact_jobs', done: true },
              { text: 'Match last quarter\'s numbers', done: true },
            ],
          },
          {
            text: 'Revenue by region',
            subtodos: [
              { text: 'Query on fact_invoices', done: true },
              { text: 'Match a month of totals with production', done: true },
            ],
          },
          {
            text: 'Technician utilization',
            subtodos: [
              { text: 'Query on the technicians dimension' },
              { text: 'Match last quarter\'s numbers' },
            ],
          },
          {
            text: 'Overdue invoices',
            subtodos: [
              { text: 'Query on fact_invoices', done: true },
              { text: 'Match the billing service\'s overdue list', done: true },
            ],
          },
        ],
      },
      {
        text: 'Cutover',
        children: [
          {
            text: 'Two-week side-by-side comparison',
            subtodos: [
              { text: 'Daily diff of the four reports' },
              { text: 'Finance sign-off on the numbers' },
            ],
          },
          {
            text: 'Switch over',
            subtodos: [
              { text: 'Switch the reporting page' },
              { text: 'Turn off reporting access to production' },
            ],
          },
        ],
      },
    ],
  },
  {
    key: 'triage',
    title: 'Support Triage Playbook',
    slug: 'support-triage-playbook',
    description: 'Rules for routing support tickets to the right person within one hour.',
    body: [
      '## Draft rules',
      '- Billing questions go to the billing rotation',
      '- App crashes go to the mobile on-call',
      '- Everything else is answered from the help center first',
    ].join('\n'),
    tags: [TAG.operations],
    trackingMode: 'manual',
    changelogMode: 'date',
    createdBy: 'sana',
    contributors: ['sana', 'ada'],
    createdDaysAgo: 80,
    // Dormant: nothing in the last three weeks, so it sorts below active projects.
    activity: { historyDays: 80, busy: 0.35, quietRecentDays: 21 },
    todos: [
      {
        text: 'Routing rules',
        children: [
          {
            text: 'Draft routing rules',
            subtodos: [
              { text: 'Billing questions go to the billing rotation', done: true },
              { text: 'App crashes go to the mobile on-call', done: true },
              { text: 'Everything else is answered from the help center first', done: true },
            ],
          },
          {
            text: 'Refunds',
            subtodos: [
              { text: 'Send refund requests to the billing rotation', done: true },
              { text: 'Add refunds to the ticket types' },
            ],
          },
          {
            text: 'Review with the support leads',
            subtodos: [
              { text: 'Walk through a week of real tickets' },
              { text: 'Collect changes from each lead' },
            ],
          },
        ],
      },
      {
        text: 'On-call schedule for crashes',
        subtodos: [
          { text: 'Weekly schedule, Monday to Monday', done: true },
          { text: 'Handover template' },
        ],
      },
      {
        text: 'Saved replies for the top ten questions',
        children: [
          {
            text: 'Find the top ten',
            subtodos: [
              { text: 'Pull last month\'s tickets' },
              { text: 'Group them by question' },
            ],
          },
          {
            text: 'Write the replies',
            subtodos: [
              { text: 'Billing questions' },
              { text: 'How-to questions' },
            ],
          },
        ],
      },
      { text: 'Measure time to first response' },
    ],
  },
  {
    key: 'tokens',
    title: 'Design Tokens',
    slug: 'design-tokens',
    description: 'One set of color, type and spacing tokens shared by the web and mobile apps.',
    body: 'Started this week. First step is an inventory of the colors in use today.',
    tags: [TAG.design],
    trackingMode: 'manual',
    changelogMode: 'date',
    createdBy: 'mira',
    contributors: ['mira'],
    // Brand new with no activity yet, so the projects list shows it as new.
    createdDaysAgo: 2,
    activity: null,
    todos: [
      {
        text: 'Color inventory',
        children: [
          {
            text: 'Inventory colors in the web app',
            subtodos: [
              { text: 'List every color in the stylesheets', done: true },
              { text: 'Note where each one is used', done: true },
              { text: 'Flag the near-duplicates', done: true },
            ],
          },
          {
            text: 'Inventory colors in the mobile app',
            subtodos: [
              { text: 'List the colors in the theme file' },
              { text: 'Compare with the web app list' },
            ],
          },
        ],
      },
      {
        text: 'Propose a first token set',
        children: [
          {
            text: 'Color',
            subtodos: [
              { text: 'Text colors', done: true },
              { text: 'Surface colors', done: true },
              { text: 'Accent colors' },
            ],
          },
          {
            text: 'Spacing and type',
            subtodos: [
              { text: 'Spacing scale on a 4 px grid' },
              { text: 'Type scale for headings and body text' },
            ],
          },
        ],
      },
      { text: 'Build step that writes each app\'s token files' },
    ],
  },
];

export interface DemoReply {
  author: PersonKey;
  body: string;
  /** Hours after the thread was posted. */
  afterHours: number;
}

export interface DemoThread {
  id: string;
  project: ProjectKey;
  daysAgo: number;
  source: 'manual' | 'auto';
  author?: PersonKey;
  synopsis: string;
  body?: string;
  pinned?: boolean;
  contributors?: PersonKey[];
  fileChanges?: Array<{ path: string; action: 'added' | 'modified' | 'deleted'; lines: number; by: PersonKey }>;
  replies?: DemoReply[];
}

export const DEMO_THREADS: DemoThread[] = [
  {
    id: 'mobile-offline-beta',
    project: 'mobile',
    daysAgo: 1,
    source: 'manual',
    author: 'jonah',
    synopsis: 'Offline job list is in beta with the north region crew',
    body: [
      'Twelve technicians have the build. What changed since last week:',
      '',
      '- Jobs for the day are cached at login',
      '- Edits made offline are queued and replayed in order',
      '- A small badge shows how many edits are waiting to sync',
      '',
      'Still open: what to show when the office edited the same job while the technician was offline.',
    ].join('\n'),
    replies: [
      { author: 'mira', body: 'Tested on the older Android tablet. Sync finished about four seconds after reconnecting.', afterHours: 2 },
      { author: 'theo', body: 'Nice. I can add the conflict banner before we widen the beta.', afterHours: 3 },
      { author: 'ada', body: 'Can we show this in Friday\'s team demo?', afterHours: 5 },
      { author: 'jonah', body: 'Yes, I\'ll prepare a short walkthrough.', afterHours: 6 },
    ],
  },
  {
    id: 'mobile-photo-capture',
    project: 'mobile',
    daysAgo: 3,
    source: 'auto',
    synopsis: [
      'Jonah added the photo capture screen and the compression step before upload.',
      '',
      'Mira updated the job card layout to show the customer\'s access notes first.',
    ].join('\n'),
    contributors: ['jonah', 'mira'],
    fileChanges: [
      { path: 'app/screens/PhotoCapture.tsx', action: 'added', lines: 182, by: 'jonah' },
      { path: 'app/lib/compressImage.ts', action: 'added', lines: 64, by: 'jonah' },
      { path: 'app/components/JobCard.tsx', action: 'modified', lines: 41, by: 'mira' },
    ],
    replies: [
      { author: 'theo', body: 'Compression looks good. Average upload went from 3.1 MB to about 400 KB in my tests.', afterHours: 20 },
    ],
  },
  {
    id: 'mobile-job-card',
    project: 'mobile',
    daysAgo: 9,
    source: 'manual',
    author: 'mira',
    pinned: true,
    synopsis: 'Job card layout: two options for review',
    body: [
      '**Option A** keeps the current order and adds access notes as a second line.',
      '',
      '**Option B** puts access notes at the top, since technicians said they read them first.',
      '',
      'Leaning towards B. Comments welcome until Thursday.',
    ].join('\n'),
    replies: [
      { author: 'jonah', body: 'B. Gate codes are the first thing anyone looks for.', afterHours: 4 },
      { author: 'sana', body: 'B from the support side too. Half of the "can\'t get in" calls are about access notes.', afterHours: 7 },
    ],
  },
  {
    id: 'billing-queue',
    project: 'billing',
    daysAgo: 1,
    source: 'auto',
    synopsis: [
      'Theo moved invoice generation into a queue worker and added retries with backoff.',
      '',
      'Jonah fixed proration for customers who change plans in the middle of a billing cycle.',
    ].join('\n'),
    contributors: ['theo', 'jonah'],
    fileChanges: [
      { path: 'services/billing/worker.ts', action: 'added', lines: 210, by: 'theo' },
      { path: 'services/billing/retry.ts', action: 'added', lines: 58, by: 'theo' },
      { path: 'services/billing/proration.ts', action: 'modified', lines: 37, by: 'jonah' },
      { path: 'services/billing/legacyInvoice.ts', action: 'deleted', lines: 144, by: 'theo' },
    ],
  },
  {
    id: 'billing-annual',
    project: 'billing',
    daysAgo: 5,
    source: 'manual',
    author: 'sana',
    synopsis: 'Two customers asked about annual invoicing',
    body: 'Both are on the team plan and want one invoice a year for their finance teams. Is this on the roadmap?',
    replies: [
      { author: 'theo', body: 'It is milestone three. Once proration is done it is mostly a new schedule type.', afterHours: 3 },
      { author: 'ada', body: 'Let\'s aim for next month. Sana, can you tell them it is planned without promising a date?', afterHours: 5 },
      { author: 'sana', body: 'Will do.', afterHours: 6 },
    ],
  },
  {
    id: 'billing-plan',
    project: 'billing',
    daysAgo: 14,
    source: 'manual',
    author: 'theo',
    synopsis: 'Plan: split billing out of the main app',
    body: [
      '1. Build the queue worker next to the current code',
      '2. Route new invoices through it behind a flag',
      '3. Move existing schedules once a month-end run passes',
      '4. Delete the old invoice code',
    ].join('\n'),
    replies: [
      { author: 'jonah', body: 'Happy to take proration while you do the worker.', afterHours: 2 },
    ],
  },
  {
    id: 'onboarding-checklist',
    project: 'onboarding',
    daysAgo: 1,
    source: 'manual',
    author: 'mira',
    synopsis: 'Welcome checklist mockups are ready for feedback',
    body: [
      'Four steps instead of nine:',
      '',
      '1. Add your company details',
      '2. Invite technicians',
      '3. Create your first job (or use the sample)',
      '4. Connect your calendar',
      '',
      'Mockups are in the design file under "Onboarding v3".',
    ].join('\n'),
    replies: [
      { author: 'ada', body: 'Much clearer. Would love a fresh pair of eyes on this too.', afterHours: 3 },
      { author: 'sana', body: 'Step 2 should say technicians get an email invite. People worry about that.', afterHours: 5 },
    ],
  },
  {
    id: 'onboarding-interviews',
    project: 'onboarding',
    daysAgo: 6,
    source: 'manual',
    author: 'ada',
    synopsis: 'Results from five new-admin interviews',
    body: [
      '- Three of five stopped before inviting technicians',
      '- Nobody understood which steps were optional',
      '- Everyone wanted to see a schedule with something on it',
    ].join('\n'),
    replies: [
      { author: 'mira', body: 'The empty schedule point is a strong one. A sample job could fix it.', afterHours: 4 },
    ],
  },
  {
    id: 'apidocs-reference',
    project: 'apidocs',
    daysAgo: 1,
    source: 'auto',
    synopsis: 'Ada rewrote the authentication guide with examples for API keys and token refresh.',
    contributors: ['ada'],
    fileChanges: [
      { path: 'docs/guides/authentication.md', action: 'modified', lines: 96, by: 'ada' },
      { path: 'docs/examples/refresh-token.sh', action: 'added', lines: 18, by: 'ada' },
    ],
  },
  {
    id: 'apidocs-endpoints',
    project: 'apidocs',
    daysAgo: 2,
    source: 'auto',
    synopsis: 'Theo documented the jobs and technicians endpoints and added request examples for each.',
    contributors: ['theo'],
    fileChanges: [
      { path: 'docs/reference/jobs.md', action: 'added', lines: 240, by: 'theo' },
      { path: 'docs/reference/technicians.md', action: 'added', lines: 175, by: 'theo' },
    ],
  },
  {
    id: 'apidocs-structure',
    project: 'apidocs',
    daysAgo: 10,
    source: 'manual',
    author: 'ada',
    synopsis: 'Proposed structure for the docs site',
    body: 'Getting started, then guides, then reference. Webhooks get their own section because they are the most asked-about topic.',
    replies: [
      { author: 'theo', body: 'Agreed. I\'ll start with the reference pages since they can be generated from the schema.', afterHours: 1 },
    ],
  },
  {
    id: 'warehouse-backfill',
    project: 'warehouse',
    daysAgo: 1,
    source: 'auto',
    synopsis: 'Jonah backfilled eighteen months of job events. Theo rebuilt the revenue by region report on the warehouse.',
    contributors: ['jonah', 'theo'],
    fileChanges: [
      { path: 'pipelines/backfill_job_events.sql', action: 'added', lines: 88, by: 'jonah' },
      { path: 'reports/revenue_by_region.sql', action: 'modified', lines: 52, by: 'theo' },
    ],
  },
  {
    id: 'warehouse-cutover',
    project: 'warehouse',
    daysAgo: 4,
    source: 'manual',
    author: 'theo',
    synopsis: 'Cutover checklist',
    body: [
      '- [x] Nightly export running for two weeks without failures',
      '- [x] Backfill complete',
      '- [ ] All four reports rebuilt',
      '- [ ] Two weeks of side-by-side numbers',
      '- [ ] Switch the reporting page',
    ].join('\n'),
  },
  {
    id: 'triage-rules',
    project: 'triage',
    daysAgo: 22,
    source: 'manual',
    author: 'sana',
    synopsis: 'First draft of the triage rules',
    body: 'Three rules to start. The goal is that every ticket has an owner within an hour.',
    replies: [
      { author: 'ada', body: 'Looks right. Can we add a rule for anything mentioning a refund?', afterHours: 6 },
      { author: 'sana', body: 'Good call, those can go straight to the billing rotation.', afterHours: 8 },
    ],
  },
];

export interface DemoNotificationFixture {
  type:
    | 'thread_reply'
    | 'thread_mention'
    | 'auto_thread_created'
    | 'manual_thread_created'
    | 'project_added'
    | 'digest_ready';
  actor?: PersonKey;
  project?: ProjectKey;
  thread?: string;
  title: string;
  body: string;
  hoursAgo: number;
  read: boolean;
}

/** Notifications for the demo visitor (the bell and the notification drawer). */
export const VISITOR_NOTIFICATIONS: DemoNotificationFixture[] = [
  { type: 'digest_ready', title: 'Your morning digest is ready', body: '5 projects had activity yesterday, 5 new threads.', hoursAgo: 2, read: false },
  { type: 'thread_reply', actor: 'ada', project: 'onboarding', thread: 'onboarding-checklist', title: 'Ada Brightwater replied to a thread in Onboarding Redesign', body: 'Much clearer. Would love a fresh pair of eyes on this too.', hoursAgo: 20, read: false },
  { type: 'thread_reply', actor: 'jonah', project: 'mobile', thread: 'mobile-offline-beta', title: 'Jonah Vell replied to a thread in Harbor Mobile 2.0', body: 'Yes, I\'ll prepare a short walkthrough.', hoursAgo: 17, read: false },
  { type: 'manual_thread_created', actor: 'mira', project: 'onboarding', thread: 'onboarding-checklist', title: 'Mira Okafor posted a thread in Onboarding Redesign', body: 'Welcome checklist mockups are ready for feedback', hoursAgo: 23, read: false },
  { type: 'auto_thread_created', project: 'billing', thread: 'billing-queue', title: 'New activity detected in Billing Service', body: 'Theo moved invoice generation into a queue worker and added retries with backoff.', hoursAgo: 22, read: false },
  { type: 'auto_thread_created', project: 'mobile', thread: 'mobile-photo-capture', title: 'New activity detected in Harbor Mobile 2.0', body: 'Jonah added the photo capture screen and the compression step before upload.', hoursAgo: 70, read: true },
  { type: 'thread_reply', actor: 'theo', project: 'billing', thread: 'billing-annual', title: 'Theo Marlowe replied to a thread in Billing Service', body: 'It is milestone three. Once proration is done it is mostly a new schedule type.', hoursAgo: 115, read: true },
  { type: 'project_added', actor: 'jonah', project: 'mobile', title: 'You were added to Harbor Mobile 2.0', body: '', hoursAgo: 24 * 30, read: true },
];

interface DemoChangelogBucket {
  /** Version-mode bucket name (e.g. `v1.3.0`) or, for date mode, days ago. */
  version?: string;
  daysAgo?: number;
  heading: string;
  added?: string[];
  fixed?: string[];
  changed?: string[];
}

const CHANGELOGS: Partial<Record<ProjectKey, DemoChangelogBucket[]>> = {
  mobile: [
    {
      version: 'v2.0.0-beta.2',
      heading: '2.0 beta 2',
      added: ['Queued edits replay in order after reconnecting', 'Badge with the number of edits waiting to sync'],
      fixed: ['Job list no longer empties when the app is reopened offline'],
    },
    {
      version: 'v2.0.0-beta.1',
      heading: '2.0 beta 1',
      added: ['Offline job list for the current day', 'Photo capture screen'],
      changed: ['Job card shows access notes first'],
    },
    {
      version: 'v1.9.4',
      heading: '1.9.4',
      fixed: ['Crash when a job had no customer phone number'],
    },
  ],
  billing: [
    {
      version: 'v0.3.0',
      heading: '0.3.0',
      added: ['Queue worker for invoice generation', 'Retries with backoff for failed invoices'],
      fixed: ['Proration for mid-cycle plan changes'],
      changed: ['Removed the old in-app invoice code path'],
    },
    {
      version: 'v0.2.0',
      heading: '0.2.0',
      added: ['Invoice preview endpoint'],
    },
  ],
  onboarding: [
    {
      daysAgo: 1,
      heading: 'Welcome checklist',
      added: ['High-fidelity mockups for the four-step checklist'],
      changed: ['Invite step explains that technicians get an email'],
    },
    {
      daysAgo: 8,
      heading: 'Research',
      added: ['Summary of five new-admin interviews'],
    },
  ],
  apidocs: [
    {
      daysAgo: 1,
      heading: 'Authentication guide',
      changed: ['Rewrote the authentication guide with key and token refresh examples'],
    },
    {
      daysAgo: 2,
      heading: 'Reference',
      added: ['Jobs endpoint reference', 'Technicians endpoint reference'],
    },
  ],
  warehouse: [
    {
      version: 'v0.4.0',
      heading: '0.4.0',
      added: ['Backfill of eighteen months of job events'],
      changed: ['Revenue by region report reads from the warehouse'],
    },
    {
      version: 'v0.3.0',
      heading: '0.3.0',
      added: ['Nightly export of job and invoice events'],
    },
  ],
};

function utcDayString(daysAgo: number, now: Date = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function renderBucket(b: DemoChangelogBucket): string {
  const lines = [`# Changelog: ${b.heading}`, ''];
  for (const [label, items] of [
    ['Added', b.added],
    ['Fixed', b.fixed],
    ['Changed', b.changed],
  ] as const) {
    if (!items || items.length === 0) continue;
    lines.push(`## ${label}`);
    for (const item of items) lines.push(`- ${item}`);
    lines.push('');
  }
  return lines.join('\n').trimEnd() + '\n';
}

/**
 * Demo changelogs for a project slug, in the same shape and order the real
 * readers return (`readAllChangelogs` for a checkout, `readGitHubChangelogs`
 * for a repo). Date-mode bucket names are computed from today.
 */
export function getDemoChangelogs(slug: string | undefined | null): ChangelogEntry[] {
  const project = DEMO_PROJECTS.find((p) => p.slug === slug);
  const buckets = project ? CHANGELOGS[project.key] : undefined;
  if (!buckets) return [];
  return sortChangelogEntries(
    buckets.map((b) => ({
      name: `${b.version ?? utcDayString(b.daysAgo ?? 0)}.md`,
      content: renderBucket(b),
    })),
  );
}

export { utcDayString };
