import { day, file, sampleRepo, COMMON_LABELS } from './helpers';

/** Onboarding Redesign: a shorter first run (date changelogs). */
export const onboardingRedesign = sampleRepo(
  'onboarding-redesign',
  'A shorter first-run experience for new customers, from five user interviews.',
  [
    file(
      'README.md',
      `# Onboarding Redesign

New customers took 11 steps to reach their first finished job. The goal is 4.

- What we heard: [[interview-notes]]
- The new flow: [[flow-v2]]
- How we'll know it worked: [[success-metrics]]
`,
    ),
    file(
      'docs/research/interview-notes.md',
      `# Interview notes

Five customers, 30 minutes each.

- Four of five stopped at "invite your team" and came back days later.
- Everyone wanted to see a sample job before entering their own.
- Nobody read the welcome video.

These shaped [[flow-v2]].
`,
    ),
    file(
      'docs/design/flow-v2.md',
      `# Flow v2

1. Sign up
2. See a sample job, already filled in
3. Create your first real job
4. Invite your team (can be skipped)

Measured with [[success-metrics]]. Background: [[interview-notes]].
`,
    ),
    file(
      'docs/design/success-metrics.md',
      `# Success metrics

- Time to first finished job: under 15 minutes (today: 2 days median)
- Share of sign-ups who invite someone in week one: 40%

Tracked on the onboarding dashboard. Ties back to [[flow-v2]].
`,
    ),
    file(
      `.teamsync/changelog/${day(-21)}.md`,
      `## Interviews done

- Five customer interviews written up in docs/research/interview-notes.md
- Main finding: people stall at "invite your team"
`,
    ),
    file(
      `.teamsync/changelog/${day(-7)}.md`,
      `## Flow v2 drafted

- Four-step flow with a sample job up front
- Success metrics agreed with support
`,
    ),
    file(
      'docs/architecture.md',
      `# Architecture

This repo holds the research and design for the new onboarding flow, not code.

- Research: the interviews and what we heard ([[interview-notes]])
- Design: the flow itself ([[flow-v2]]) and how we measure it ([[success-metrics]])

The app changes ship from the main app's repo once the flow is agreed.
`,
    ),
    file(
      'docs/development.md',
      `# Working in this repo

1. Add new findings to the research folder and link them from [[interview-notes]].
2. Change the flow in [[flow-v2]], and note at the bottom what changed and why.
3. Ask for a review before a design goes to build.
`,
    ),
  ],
  [
    {
      n: 1, title: 'Interview five new customers', by: 'mira', to: ['mira'], labels: ['research'], opened: -35, closed: -21,
      text: 'Half-hour calls with customers who signed up in the last 60 days.',
      estimate: { value: 1, unit: 'weeks' }, actual: { value: 2, unit: 'weeks' },
      comments: [['mira', 72, 'Three done, two booked for next week.'], ['ada', 80, 'Great. Share notes in research/ when ready.']],
    },
    {
      n: 2, title: 'Design the four-step flow', by: 'mira', to: ['mira', 'visitor'], labels: ['feature'], opened: -18,
      text: 'Wireframes for the flow in design/flow-v2.md.',
      estimate: { low: 1, high: 2, unit: 'weeks' }, due: 5, sub: [3, 4, 5], rollup: 'auto',
    },
    {
      n: 3, title: 'Sample job screen', by: 'mira', to: ['mira'], labels: ['feature'], opened: -16, closed: -4,
      text: 'A filled-in job the customer can click through before creating their own.',
      estimate: { value: 3, unit: 'days' }, actual: { value: 4, unit: 'days' },
    },
    {
      n: 4, title: 'Make "invite your team" skippable', by: 'mira', to: ['visitor'], labels: ['feature'], opened: -14,
      text: 'A clear "later" link, and a reminder card on the dashboard a day later.',
      estimate: { value: 2, unit: 'days' }, due: 1,
    },
    {
      n: 5, title: 'Copy for each step', by: 'sana', to: ['sana'], labels: ['docs'], opened: -10,
      text: 'One sentence per screen. Plain words, no jargon.',
      estimate: { value: 1, unit: 'days' }, due: -2,
      comments: [['sana', 20, 'Draft in the shared doc. Step 3 still too long.']],
    },
    {
      n: 6, title: 'Onboarding dashboard', by: 'ada', to: ['theo'], labels: ['feature'], opened: -6,
      text: 'Time to first finished job and week-one invites, per sign-up cohort.',
      estimate: { low: 2, high: 4, unit: 'days' }, due: 14, sub: [12, 13], rollup: 'auto',
    },
    {
      n: 7, title: 'Drop the welcome video', by: 'mira', labels: ['chore'], opened: -20, closed: -15,
      text: 'Nobody in the interviews watched it.',
      estimate: { value: 1, unit: 'hours' }, actual: { value: 1, unit: 'hours' },
    },
    {
      n: 8, title: 'Usability test with three new admins', by: 'mira', to: ['mira'], labels: ['research'], opened: -3,
      text: 'Watch three admins who signed up this month go through the four steps.',
      estimate: { low: 1, high: 2, unit: 'weeks' }, due: 12, sub: [9, 10, 11], rollup: 'auto',
    },
    {
      n: 9, title: 'Recruit three new admins', by: 'mira', to: ['ada'], labels: ['research'], opened: -3,
      text: 'Admins who signed up this month and have not finished a job yet.',
      estimate: { value: 4, unit: 'hours' }, due: 5,
      comments: [['ada', 20, 'Two have said yes. Asking support for a third.']],
    },
    {
      n: 10, title: 'Task script for the sessions', by: 'mira', to: ['mira'], labels: ['docs'], opened: -3, closed: -1,
      text: 'Four tasks, one per step, read out the same way in every session.',
      estimate: { value: 3, unit: 'hours' }, actual: { value: 2, unit: 'hours' },
    },
    {
      n: 11, title: 'Clickable prototype of the four steps', by: 'mira', to: ['visitor'], labels: ['feature'], opened: -2,
      text: 'Built from the "Onboarding v3" mockups, with the sample job filled in.',
      estimate: { value: 2, unit: 'days' }, due: 8,
    },
    {
      n: 12, title: 'Time to first finished job', by: 'ada', to: ['theo'], labels: ['feature'], opened: -6,
      text: 'Median per weekly sign-up cohort. Today it is 2 days; the goal is under 15 minutes.',
      estimate: { value: 2, unit: 'days' }, due: 10,
    },
    {
      n: 13, title: 'Week-one invites by sign-up cohort', by: 'ada', to: ['theo'], labels: ['feature'], opened: -6,
      text: 'Share of new sign-ups who invite someone in their first week. The target is 40%.',
      estimate: { value: 1, unit: 'days' }, due: 14,
    },
  ],
  COMMON_LABELS,
);
