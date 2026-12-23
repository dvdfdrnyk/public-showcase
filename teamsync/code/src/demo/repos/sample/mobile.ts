import { file, sampleRepo, COMMON_LABELS } from './helpers';

/** Harbor Mobile 2.0: the technician app rebuild (version changelogs). */
export const harborMobile = sampleRepo(
  'harbor-mobile',
  'Harbor technician app, 2.0 rebuild: offline job lists, photo capture, faster sync.',
  [
    file(
      'README.md',
      `# Harbor Mobile 2.0

The technician app our field crews use to see the day's jobs, capture photos and close work orders.

- How it stores jobs without signal: [[offline-sync|Offline sync]]
- Photos and their upload queue: [[photo-capture]]
- What we decided and why: [[decisions]]
- Release steps: [[release-checklist]]

Built with React Native. The API lives in the billing and jobs services.
`,
    ),
    file(
      'docs/offline-sync.md',
      `# Offline sync

Technicians lose signal in basements and plant rooms, so the job list must work offline.

## How it works
1. At the start of a shift the app pulls the day's jobs and their parts lists.
2. Every change is written to a local queue first.
3. When the network returns, the queue replays in order. Conflicts go to the dispatcher.

Photos have their own queue: see [[photo-capture]].

## Background sync (in progress)
The queue also replays every 15 minutes while the app is open, and photo uploads wait while the battery is low. One more replay after the app is closed is still to come.

## Open questions
- How long to keep a finished job on the device (see [[decisions]]).
`,
    ),
    file(
      'docs/photo-capture.md',
      `# Photo capture

Each job can carry up to 12 photos. They are resized on the phone to 1600 px before upload.

Uploads wait in their own queue so a slow photo never blocks a status change. The queue shares the retry rules from [[offline-sync]].
`,
    ),
    file(
      'docs/decisions.md',
      `# Decisions

| # | Decision | Why |
|---|---|---|
| 1 | Keep finished jobs on the device for 7 days | Crews look back at last week's notes |
| 2 | One queue per kind of change | A stuck photo must not hold up [[offline-sync|job updates]] |
| 3 | Beta through the internal store first | Faster fixes than store review |

Related: [[release-checklist]].
`,
    ),
    file(
      'docs/release-checklist.md',
      `# Release checklist

- [ ] Version bumped and changelog written
- [ ] Offline run-through on a phone in flight mode ([[offline-sync]])
- [ ] 20 photos queued and uploaded on a slow network ([[photo-capture]])
- [ ] Beta notes sent to the crew leads
`,
    ),
    file(
      '.teamsync/changelog/v2.0.0-beta.1.md',
      `## v2.0.0-beta.1

### Added
- Offline job list for the whole shift
- Local change queue that replays when the network returns

### Fixed
- Job notes no longer lost when the app is closed mid-edit
`,
    ),
    file(
      '.teamsync/changelog/v2.0.0-beta.2.md',
      `## v2.0.0-beta.2

### Added
- Photo capture with its own upload queue

### Changed
- Photos resized to 1600 px on the phone before upload
`,
    ),
    file(
      'src/sync/queue.ts',
      `// A change waiting to reach the server. Replayed in order when online.
export interface QueuedChange {
  id: string;
  jobId: string;
  kind: 'status' | 'note' | 'parts';
  payload: unknown;
  queuedAt: number;
}

export function nextToSend(queue: QueuedChange[]): QueuedChange | undefined {
  return [...queue].sort((a, b) => a.queuedAt - b.queuedAt)[0];
}
`,
    ),
    file(
      'docs/architecture.md',
      `# Architecture

Three parts, each with its own doc:

- The job list and its local store, which work without signal: [[offline-sync]]
- The photo queue, kept apart so a slow upload never blocks a job update: [[photo-capture]]
- The sync client in \`src/sync\`, which replays queued changes in order

The app talks to the jobs and billing services and keeps no payment details on the device.
`,
    ),
    file(
      'docs/development.md',
      `# Development

1. Install the dependencies and start the simulator.
2. Point the app at the staging API in your local settings.
3. Run the tests before each pull request. The queue tests live in \`tests/\`.

Release steps are in [[release-checklist]].
`,
    ),
    file(
      'tests/sync/queue.test.ts',
      `import { nextToSend } from '../../src/sync/queue';

test('the oldest change goes first', () => {
  const first = { id: 'a', jobId: 'J-1', kind: 'status' as const, payload: null, queuedAt: 1 };
  const second = { ...first, id: 'b', queuedAt: 2 };
  expect(nextToSend([second, first])?.id).toBe('a');
});
`,
    ),
  ],
  [
    {
      n: 1, title: 'Offline job list for a full shift', by: 'jonah', to: ['jonah'], labels: ['feature'], opened: -40, closed: -18,
      text: 'Pull the day’s jobs at shift start and keep them usable with no signal. See docs/offline-sync.md.',
      estimate: { low: 1, high: 2, unit: 'weeks' }, actual: { value: 2, unit: 'weeks' }, sub: [2, 3], rollup: 'auto',
      comments: [['mira', 30, 'Tested in the plant room at the depot: worked for the whole visit.'], ['jonah', 50, 'Closing: replay is stable on all three test phones.']],
    },
    {
      n: 2, title: 'Local change queue', by: 'jonah', to: ['jonah'], labels: ['feature'], opened: -38, closed: -24,
      text: 'Write every change to a local queue first and replay it in order when online.',
      estimate: { value: 4, unit: 'days' }, actual: { value: 5, unit: 'days' },
    },
    {
      n: 3, title: 'Conflict hand-off to the dispatcher', by: 'ada', to: ['theo'], labels: ['feature'], opened: -36, closed: -19,
      text: 'When a replayed change conflicts, show it to the dispatcher instead of overwriting.',
      estimate: { value: 3, unit: 'days' }, actual: { value: 3, unit: 'days' },
      comments: [['theo', 6, 'Dispatcher view shows both versions side by side.']],
    },
    {
      n: 4, title: 'Photo capture and upload queue', by: 'jonah', to: ['jonah', 'visitor'], labels: ['feature'], opened: -20, closed: -2,
      text: 'Up to 12 photos per job, resized on the phone, uploaded from their own queue.',
      estimate: { low: 1, high: 2, unit: 'weeks' }, actual: { value: 2, unit: 'weeks' }, due: 4, sub: [5, 6, 7], rollup: 'auto',
      comments: [['ada', 20, 'Can we keep the original for warranty claims?'], ['jonah', 26, 'Originals stay on the phone for 7 days, per the decisions page.']],
    },
    {
      n: 5, title: 'Resize photos to 1600 px before upload', by: 'jonah', to: ['jonah'], labels: ['feature'], opened: -18, closed: -6,
      text: 'Cuts upload size by about 80% on a typical phone camera.',
      estimate: { value: 2, unit: 'days' }, actual: { value: 1, unit: 'days' },
    },
    {
      n: 6, title: 'Retry rules shared with the change queue', by: 'jonah', to: ['visitor'], labels: ['chore'], opened: -15, closed: -2,
      text: 'Back off 5 s, 30 s, 2 min, then every 10 min. Same rules as the change queue.',
      estimate: { value: 1, unit: 'days' }, actual: { value: 1, unit: 'days' }, due: -1,
    },
    {
      n: 7, title: 'Show upload progress on the job card', by: 'mira', to: ['mira'], labels: ['feature'], opened: -12, closed: -2,
      text: 'A small ring on each photo thumbnail until it has reached the server.',
      estimate: { low: 1, high: 2, unit: 'days' }, actual: { value: 2, unit: 'days' }, due: 3,
      comments: [['mira', 4, 'Mock-up attached in the design file, frame “Job card / uploading”.']],
    },
    {
      n: 8, title: 'App crashes when a job has no address', by: 'theo', to: ['jonah'], labels: ['bug'], opened: -3, closed: -1,
      text: 'Seen on two jobs created by phone. The map preview assumes an address.',
      estimate: { value: 3, unit: 'hours' }, actual: { value: 3, unit: 'hours' }, due: 0,
    },
    {
      n: 9, title: 'Beta through the internal store', by: 'ada', to: ['ada'], labels: ['chore'], opened: -8,
      text: 'Ship beta 3 to crew leads through the internal store, then collect notes for a week.',
      estimate: { value: 2, unit: 'days' }, due: 9,
    },
    {
      n: 10, title: 'Dark mode for night shifts', by: 'sana', labels: ['feature', 'research'], opened: -30, closed: -10, notPlanned: true,
      text: 'Night crews asked for a darker screen.',
      comments: [['ada', 48, 'Not for 2.0. The OS setting covers most of it; revisit after launch.']],
    },
    {
      n: 11, title: 'Background sync', by: 'jonah', to: ['jonah'], labels: ['feature'], opened: -10,
      text: 'Sync on a schedule instead of only when the app opens. See docs/offline-sync.md.',
      estimate: { low: 1, high: 2, unit: 'weeks' }, due: 18, sub: [12, 13, 14], rollup: 'auto',
    },
    {
      n: 12, title: 'Sync every 15 minutes while the app is open', by: 'jonah', to: ['jonah'], labels: ['feature'], opened: -10, closed: -2,
      text: 'Replay the change queue on a timer, not only when the network comes back.',
      estimate: { value: 2, unit: 'days' }, actual: { value: 2, unit: 'days' }, due: 6,
      comments: [['jonah', 30, 'Working on Android. iOS next.']],
    },
    {
      n: 13, title: 'Sync after the app is closed', by: 'jonah', to: ['theo'], labels: ['feature'], opened: -9,
      text: 'Finish sending queued changes and photos after the technician closes the app.',
      estimate: { low: 2, high: 3, unit: 'days' }, due: 14,
    },
    {
      n: 14, title: 'Skip photo uploads on low battery', by: 'mira', to: ['visitor'], labels: ['feature'], opened: -7, closed: -1,
      text: 'Hold photo uploads below 15% battery. Status changes still go out.',
      estimate: { value: 4, unit: 'hours' }, actual: { value: 4, unit: 'hours' }, due: 16,
    },
    {
      n: 15, title: 'Banner for sync conflicts', by: 'jonah', to: ['theo'], labels: ['feature'], opened: -1,
      text: 'When the office edited the same job while the technician was offline, show a banner on the job until someone picks a version.',
      estimate: { value: 2, unit: 'days' }, due: 5,
    },
    {
      n: 16, title: 'Widen the beta to every crew', by: 'ada', to: ['jonah'], labels: ['chore'], opened: -2,
      text: 'Once beta 3 is stable with the crew leads, open it to all crews.',
      estimate: { low: 1, high: 2, unit: 'weeks' }, due: 21, sub: [9, 15, 17], rollup: 'auto',
    },
    {
      n: 17, title: 'Release notes for the app stores', by: 'jonah', to: ['mira'], labels: ['docs'], opened: -2,
      text: 'Short notes for both stores, written from the beta changelogs.',
      estimate: { value: 1, unit: 'days' }, due: 20,
    },
  ],
  COMMON_LABELS,
);
