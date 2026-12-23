import { day, file, sampleRepo, COMMON_LABELS } from './helpers';

/** Public API Docs: reference and guides (date changelogs). */
export const publicApiDocs = sampleRepo(
  'public-api-docs',
  'Reference and guides for the customer-facing REST API.',
  [
    file(
      'README.md',
      `# Public API Docs

The docs site for our REST API.

- Start here: [[getting-started]]
- Signing requests: [[authentication]]
- Endpoints: [[jobs-endpoint]], [[technicians-endpoint]]
- Errors and limits: [[errors]]
`,
    ),
    file(
      'docs/guides/getting-started.md',
      `# Getting started

1. Create an API key in Settings.
2. Sign every request as described in [[authentication]].
3. List today's jobs with the [[jobs-endpoint]].

If something goes wrong, check [[errors]].
`,
    ),
    file(
      'docs/guides/authentication.md',
      `# Authentication

Send your key in the \`Authorization: Bearer\` header. Keys can be read-only or read-write.

## Refreshing a token
Tokens last one hour. Send the refresh token to \`POST /v1/auth/refresh\` before then to get a new one.

Rate limits are per key: see [[errors]].
`,
    ),
    file(
      'docs/reference/jobs-endpoint.md',
      `# Jobs

\`GET /v1/jobs?date=YYYY-MM-DD\` lists jobs for a day.

\`POST /v1/jobs\` creates a job. Assign it with the [[technicians-endpoint]].
`,
    ),
    file(
      'docs/reference/technicians-endpoint.md',
      `# Technicians

\`GET /v1/technicians\` lists technicians and their skills.

Used with the [[jobs-endpoint]] to assign work.
`,
    ),
    file(
      'docs/reference/errors.md',
      `# Errors and limits

| Code | Meaning |
|---|---|
| 401 | Missing or wrong key ([[authentication]]) |
| 429 | Over 300 requests a minute for this key |
`,
    ),
    file(
      `.teamsync/changelog/${day(-28)}.md`,
      `## Reference pages

- Jobs and technicians endpoints documented
- Error table
`,
    ),
    file(
      `.teamsync/changelog/${day(-6)}.md`,
      `## Guides

- Getting started guide
- Authentication guide with key types
`,
    ),
    file(
      'docs/architecture.md',
      `# Architecture

The docs site is built from the Markdown in this repo.

- Guides walk through one task from start to finish: [[getting-started]], [[authentication]]
- Reference pages describe one endpoint each: [[jobs-endpoint]], [[technicians-endpoint]]
- [[errors]] lists every error code the API returns.
`,
    ),
    file(
      'docs/development.md',
      `# Development

1. Write or change a page in the guides or reference folder.
2. Check every example request against the staging API.
3. Link new pages from the README so readers can find them.
`,
    ),
  ],
  [
    {
      n: 1, title: 'Document the jobs endpoint', by: 'ada', to: ['ada'], labels: ['docs'], opened: -40, closed: -28,
      text: 'Parameters, a sample response and the common errors.',
      estimate: { value: 2, unit: 'days' }, actual: { value: 3, unit: 'days' },
    },
    {
      n: 2, title: 'Guides section', by: 'ada', to: ['ada', 'sana'], labels: ['docs'], opened: -20,
      text: 'Getting started, authentication, pagination and webhooks.',
      estimate: { low: 1, high: 2, unit: 'weeks' }, due: 3, sub: [3, 11, 4, 5], rollup: 'auto',
    },
    {
      n: 3, title: 'Getting started guide', by: 'ada', to: ['ada'], labels: ['docs'], opened: -18, closed: -6,
      text: 'From API key to the first successful request in five minutes.',
      estimate: { value: 1, unit: 'days' }, actual: { value: 1, unit: 'days' },
    },
    {
      n: 4, title: 'Pagination guide', by: 'sana', to: ['visitor'], labels: ['docs'], opened: -12, closed: -2,
      text: 'Cursor pagination with a worked example.',
      estimate: { value: 4, unit: 'hours' }, actual: { value: 4, unit: 'hours' }, due: 0,
    },
    {
      n: 5, title: 'Webhooks guide', by: 'sana', to: ['sana'], labels: ['docs', 'blocked'], opened: -10,
      text: 'Waiting for the webhook signing change to ship.',
      estimate: { value: 1, unit: 'days' }, due: 10,
      comments: [['sana', 6, 'Blocked until the signing header is final.'], ['ada', 30, 'Signing change lands next sprint.']],
    },
    {
      n: 6, title: 'Example for 429 responses is wrong', by: 'jonah', to: ['ada'], labels: ['bug'], opened: -4, closed: -1,
      text: 'The Retry-After value in the example is in milliseconds; the API sends seconds.',
      estimate: { value: 1, unit: 'hours' }, actual: { value: 1, unit: 'hours' }, due: -1,
    },
    {
      n: 7, title: 'Search box for the docs site', by: 'theo', labels: ['feature', 'research'], opened: -25,
      text: 'Client-side search over page titles and headings.',
      estimate: { low: 2, high: 3, unit: 'days' }, due: 21,
    },
    {
      n: 8, title: 'Endpoint reference', by: 'ada', to: ['theo'], labels: ['docs'], opened: -42, closed: -1,
      text: 'One page per resource: jobs, technicians and invoices.',
      estimate: { low: 1, high: 2, unit: 'weeks' }, actual: { value: 2, unit: 'weeks' }, due: 9, sub: [1, 9, 10], rollup: 'auto',
    },
    {
      n: 9, title: 'Document the technicians endpoint', by: 'ada', to: ['theo'], labels: ['docs'], opened: -38, closed: -28,
      text: 'Skills, a sample response and how to use it with the jobs endpoint.',
      estimate: { value: 2, unit: 'days' }, actual: { value: 2, unit: 'days' },
    },
    {
      n: 10, title: 'Document the invoices endpoint', by: 'ada', to: ['theo'], labels: ['docs'], opened: -10, closed: -1,
      text: 'Listing invoices, the invoice statuses and request examples.',
      estimate: { value: 2, unit: 'days' }, actual: { value: 2, unit: 'days' }, due: 9,
      comments: [['theo', 4, 'Started from the billing service schema.']],
    },
    {
      n: 11, title: 'Authentication guide', by: 'ada', to: ['ada'], labels: ['docs'], opened: -16, closed: -6,
      text: 'Key types, the Authorization header and token refresh.',
      estimate: { value: 1, unit: 'days' }, actual: { value: 2, unit: 'days' },
    },
    {
      n: 12, title: 'Token refresh example', by: 'ada', to: ['ada'], labels: ['docs'], opened: -3, closed: -1,
      text: 'Add a token refresh example to the authentication guide.',
      estimate: { value: 2, unit: 'hours' }, actual: { value: 2, unit: 'hours' },
    },
  ],
  COMMON_LABELS,
);
