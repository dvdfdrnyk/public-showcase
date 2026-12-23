import { createHash } from 'crypto';
import { SAMPLE_CAPTURED_AT, SAMPLE_OWNER, SAMPLE_REPO_FOR } from '../repos/sample';
import { at, file } from '../repos/sample/helpers';
import type { SnapshotFile } from '../repos/types';

/**
 * The demo copy's sample memory library (the Memory page): a made-up shared
 * Claude Code memory registry for the sample team, written by hand and never
 * on GitHub. It mirrors the real registry repo file for file (memory-sync
 * SPEC §4/§5, .claude/memory-sync/lib.cjs and export.cjs):
 *   - `registry.json`: `{ next_id, manifests: { <scope>: <manifest path> } }`;
 *   - `subtags.json` at the root: the sub-tag categories;
 *   - one manifest per scope (`global/global-manifest.json`,
 *     `projects/<preset>/project-<preset>-manifest.json`) whose entries carry
 *     what the export writes (id, name, file, type, version, last_modified,
 *     hash) and no description, so the page fills it from each memory's
 *     front matter, as it does for the real registry;
 *   - one `.md` per memory, front matter written the way the export writes it.
 * So the page's real browse and compose code reads it unchanged
 * (lib/memory-registry/registry.ts). It is bundled in the build, loaded into
 * demo_base with the repo snapshots (lib/demo-base.ts) and served from there
 * (lib/memory-registry/demo.ts), never fetched.
 *
 * Globals are habits any of the team's repos can use. The presets are keyed
 * by a sample repo's name, so the page picks the preset when a visitor picks
 * that project (Harbor Mobile 2.0, Billing Service).
 */

export const MEMORY_SNAPSHOT_FORMAT = 1;

export interface MemoryRegistrySnapshot {
  format: typeof MEMORY_SNAPSHOT_FORMAT;
  /** The made-up registry repo, under the sample repos' made-up owner (SAMPLE_OWNER), never on GitHub. */
  owner: string;
  name: string;
  ref: string;
  captured_at: string;
  /** Every file of the registry repo, by repo-relative path. */
  files: SnapshotFile[];
}

type MemoryType = 'feedback' | 'project' | 'reference';

interface SampleMemory {
  id: number;
  name: string;
  /** The file name in its scope folder. */
  file: string;
  type: MemoryType;
  version: number;
  /** Days from the capture time it last changed (negative: before). */
  changed: number;
  /** Front matter `description` (no double quotes: it is written quoted). */
  description: string;
  subtags: string[];
  body: string;
}

const HARBOR = SAMPLE_REPO_FOR.mobile.name;
const BILLING = SAMPLE_REPO_FOR.billing.name;

// PLACEHOLDER TEXT (memory demo, for David's text pass): the sample library's
// categories, memories and presets below are all shown on the Memory page.
// Every memory is made up for the demo. They follow the shape real memories
// have (a rule, then **Why:** with the incident behind it, then **How to
// apply:** with steps and exceptions, then [[links]] to related memories), and
// the presets name the sample repos' real files and issues (repos/sample/).
const SUBTAGS = {
  version: 1,
  subtags: [
    {
      id: 'engp',
      label: 'engineering-practice',
      definition: 'How the team writes code and makes technical choices: style, structure, tests and data.',
    },
    {
      id: 'wflow',
      label: 'workflow-process',
      definition: 'How a change moves from a task to a merged pull request: commits, reviews and the size of a change.',
    },
    {
      id: 'colab',
      label: 'collaboration-protocol',
      definition: 'Where Claude Code stops and checks with a person before it acts.',
    },
    {
      id: 'writ',
      label: 'writing-style',
      definition: 'How the team writes text that people read: interface text, docs and release notes.',
    },
    {
      id: 'incid',
      label: 'debugging-incidents',
      definition: 'How the team tracks down a problem, and what it writes down after an incident so it does not happen twice.',
    },
    {
      id: 'projk',
      label: 'project-knowledge',
      definition: 'Facts and standing decisions about one project: how it works and why it was built that way.',
    },
  ],
};

const GLOBALS: SampleMemory[] = [
  {
    id: 1,
    name: 'coding-conventions',
    file: 'feedback_coding_conventions.md',
    type: 'feedback',
    version: 4,
    changed: -40,
    description: 'TypeScript conventions for every repo: named exports, early returns, no any, one component per file, and types narrowed once at the edges.',
    subtags: ['engp'],
    body: `
Follow the team's TypeScript conventions in every repo, in new code and in any function you rewrite.

- Use named exports. Use a default export only where a framework asks for one, such as a page or a screen.
- Return early instead of nesting if blocks. Handle the error or empty case first, then the main path.
- No \`any\`. Use \`unknown\` at the edges (API responses, queue payloads, parsed JSON) and narrow it once, in one function, before the rest of the code sees it.
- One React component per file, named like the file: \`JobCard.tsx\` exports \`JobCard\`.
- Keep a function short enough to read without scrolling. If it needs comments to mark its sections, split it at those sections.
- Name booleans as questions: \`isOverdue\`, \`hasPhotos\`, not \`overdue\` or \`photos\`.

**Why:** The team moves between repos every week, and the same shape everywhere makes a new repo quick to read. The \`unknown\` rule came from billing-service: a payment provider's response typed as \`any\` let a missing \`amount\` through as \`undefined\`, and three invoice PDFs rendered with an empty total before anyone noticed.

**How to apply:**
1. Match these in all new code.
2. In older code, follow the file's existing style unless the task is to change it. Don't mix a style cleanup into a bug fix; give it its own pull request ([[small-pull-requests]]).
3. When you meet \`any\` in a file you are already changing, replace it if the fix stays in that file. If it spreads further, leave a \`TODO(types)\` comment and mention it in the pull request.

Do: \`function parseJob(raw: unknown): Job\`, called once where the response arrives.
Don't: \`const job = response.data as Job\`, trusted everywhere after.

Related: [[test-habits]], [[review-checklist]].
`,
  },
  {
    id: 2,
    name: 'review-checklist',
    file: 'reference_review_checklist.md',
    type: 'reference',
    version: 3,
    changed: -25,
    description: 'What to check before approving a pull request: scope, tests, risky changes, failure paths, docs and size, and how to report each one.',
    subtags: ['wflow'],
    body: `
Before you approve a pull request, or say one is ready, go through this list in order.

1. **Scope.** It does what the task asked, and nothing the task did not ask for. Unrelated cleanups go in their own pull request.
2. **Tests.** New behavior has a test, a bug fix has a test that failed before the fix, and the whole suite passes ([[test-habits]]).
3. **Risk.** Anything risky is called out in the description: data migrations, deletes, permission checks, money, anything that runs on a schedule.
4. **Failure paths.** Each error message says what happened and what to do next ([[plain-interface-text]]). Network calls have a timeout, and retried work is safe to repeat.
5. **Docs.** The docs and the changelog are updated when behavior changes. A new setting or environment variable is in the README.
6. **Size.** If you can't review it in one sitting, say so and suggest how to split it ([[small-pull-requests]]).

**Why:** Reviews used to be a quick read of the diff, and the same few problems kept getting through: a fix with no test, a migration nobody flagged, an error message that only made sense to the person who wrote it. A fixed list catches them every time, and it tells the author exactly what was checked.

**How to apply:**
- When asked to review, report on every point, including the ones that pass. Write "Tests: pass, a new test covers the empty-address case" rather than leaving the point out.
- Mark each finding as blocking or not. Scope, tests, risk and broken behavior block an approval; wording and naming are suggestions.
- If you can't check a point (for example, you can't run the app), say so plainly instead of approving around it ([[verify-before-done]]).

Example report:

  Scope: pass. Tests: pass, 2 new. Risk: one migration, flagged in the description.
  Failure paths: the timeout message shows a raw status code (blocking).
  Docs: changelog updated. Size: fine.
`,
  },
  {
    id: 3,
    name: 'commit-message-style',
    file: 'feedback_commit_message_style.md',
    type: 'feedback',
    version: 3,
    changed: -60,
    description: 'Write the subject as a command, under 72 characters, and use the body to say why the change was made; one logical change per commit.',
    subtags: ['wflow', 'writ'],
    body: `
Commit messages follow one style across the team.

- The subject is a command, under 72 characters, with no full stop: "Add offline banner", not "Added offline banner" or "banner stuff".
- When a repo has more than one area, start the subject with the area in lower case: "sync: replay the queue in order".
- Then a blank line, and a body that says why the change was made and anything a reviewer would not guess from the diff. The diff already shows what changed.
- End the body with the task it belongs to, such as "Task #23", on its own line.
- One logical change per commit. If the body needs "and also", it is probably two commits.

**Why:** The changelog and the weekly update are written from the commit history. When subjects read like "fix" or "wip", writing the changelog means opening every diff again. Bodies that say why also pay off later: "why do photo uploads back off?" is answered by \`git log\`, not by whoever happens to remember.

**How to apply:**
1. Write the subject last, once you know what the change really does.
2. Before you push, read \`git log --oneline\` for your branch, and fold "fix typo" and "wip" commits into the commit they belong to.
3. Don't rewrite commits that are already on a shared branch to tidy them ([[ask-before-destructive-actions]]).

Example:

  sync: retry photo uploads with the change queue's backoff

  Photos retried every 5 seconds with no limit, which drained the
  battery on a bad connection. They now back off like job changes.

  Task #6

Related: [[small-pull-requests]].
`,
  },
  {
    id: 4,
    name: 'test-habits',
    file: 'feedback_test_habits.md',
    type: 'feedback',
    version: 2,
    changed: -18,
    description: 'Write a failing test before fixing a bug, mirror the source path under tests/, change tests with the behavior they cover, and run the whole suite before pushing.',
    subtags: ['engp'],
    body: `
How the team writes and runs tests, in every repo.

- **Bug fixes start with a failing test.** Write a test that fails because of the bug, watch it fail, then fix the bug and watch it pass.
- **Tests mirror the source tree.** \`src/sync/queue.ts\` is tested in \`tests/sync/queue.test.ts\`, and \`src/numbering.ts\` in \`tests/numbering.test.ts\`.
- **Behavior and its tests change together.** When a change alters what the code does, update its tests in the same pull request. A renamed button or a new confirm step counts.
- **Test what a person would notice,** not how the code is built: "the oldest change is sent first", not "the sort function was called".
- **Run the whole suite before you push,** not only the tests for the file you changed.

**Why:** In billing-service, a failed save once skipped an invoice number (issue #6), and finance found the gap a week later. The fix shipped with a test that saves, fails, saves again and checks there is no gap. When a refactor brought the same bug back two months later, that test caught it before review. Tests that fall behind the code do the opposite: they fail later, far from the change that broke them, and someone has to work out whether the test or the code is wrong.

**How to apply:**
1. For a bug report, reproduce it in a test before you open the code you suspect.
2. If a test is hard to write, say so in the pull request rather than skipping it. A function that is hard to test is often doing two jobs.
3. A flaky test is a bug. Don't rerun it until it passes; find out why, or skip it with a linked task.
4. Never delete or loosen a failing test to get a change through without saying why in the pull request.

Related: [[debugging-approach]], [[verify-before-done]], [[review-checklist]].
`,
  },
  {
    id: 5,
    name: 'small-pull-requests',
    file: 'feedback_small_pull_requests.md',
    type: 'feedback',
    version: 2,
    changed: -33,
    description: 'Keep a pull request small and about one thing; split a large change into steps that each leave the app working, and say which step each one is.',
    subtags: ['wflow'],
    body: `
Keep each pull request to one change that a reviewer can read in one sitting, about 15 minutes. As a guide, that is under 400 changed lines, not counting generated files and lockfiles.

**Why:** Small pull requests get reviewed the same day, and their reviews catch more. The Harbor Mobile photo queue first went up as one 2,100-line pull request: capture, resizing, the queue and the retry rules together. It waited a week, the review skimmed the queue code, and a retry bug in it reached the crew leads' beta. The next large feature went up as four pull requests, and each was reviewed within a day.

**How to apply:**
1. Before you start, write the steps in the task. For example: (1) add the data model, (2) add the queue with nothing calling it, (3) wire up the screen, (4) remove the old path.
2. Each step leaves the app working and the tests passing. Hide an unfinished screen behind a feature flag instead of leaving it broken.
3. Say in each description which step it is and what comes next: "Step 2 of 4. Adds the photo queue; nothing calls it yet."
4. Keep refactors and behavior changes apart. A rename across 30 files is fine as its own pull request, because it is quick to review when nothing else changes.

**When a big pull request is fine:**
- Generated code, a lockfile, or a mechanical rename done by a script.
- Reverting a change that broke production. Revert first, split later.

If a change grows past the guide while you work, stop and propose a split before you push, not after review starts.

Do: "Step 1 of 3: add the reminders table and its model. No reminders are sent yet."
Don't: "Reminders, plus some cleanup in invoices and a fix for the date picker."

Related: [[commit-message-style]], [[review-checklist]].
`,
  },
  {
    id: 6,
    name: 'ask-before-destructive-actions',
    file: 'feedback_ask_before_destructive_actions.md',
    type: 'feedback',
    version: 3,
    changed: -12,
    description: 'Check with a person before deleting data, rewriting shared history, running a migration on shared data, or changing settings other people rely on.',
    subtags: ['colab'],
    body: `
Stop and ask before you:

- delete files, branches or records you did not create in this session;
- force-push, or rewrite the history of a shared branch;
- run a migration or a bulk update against a shared database, staging included;
- change settings that affect other people, such as CI, branch protection or who has access;
- send anything outside the team: an email to customers, a post in a shared channel, a release.

Say what you are about to do, what it affects and how it could be undone, then wait for a clear yes. A yes covers that one action, not the next one that looks like it.

**Why:** None of these is easy to undo, and each one affects the rest of the team. In billing-service, a cleanup script meant for a local database ran against staging, because the connection string came from the shell. It deleted a week of test invoices that two people were using to check the reminder schedule, and the data had to be rebuilt by hand.

**How to apply:**
1. Before a destructive command, print its target (the branch, the database host, the folder) and repeat it in your message.
2. Prefer the reversible option: archive instead of delete, a new branch instead of a force-push, a dry run before a bulk update.
3. Things you created in this session, such as a scratch branch or a temp file, are yours to clean up without asking.
4. If someone said yes to a similar action earlier, still ask for this one. A yes does not carry over.

Example ask:

  I'm about to delete the branch photo-queue-old on the shared remote.
  It has 3 commits that are not on main. I can restore it from its
  last commit afterward if needed. OK to delete it?

Related: [[verify-before-done]], [[incident-write-ups]].
`,
  },
  {
    id: 7,
    name: 'dates-in-utc',
    file: 'feedback_dates_in_utc.md',
    type: 'feedback',
    version: 2,
    changed: -50,
    description: "Store and send times in UTC, keep date-only values as calendar days, and convert to the reader's time zone only when showing them.",
    subtags: ['engp'],
    body: `
- Store every time in UTC, as an ISO 8601 string ending in \`Z\` or as a database date.
- Send UTC between services and in queue payloads.
- Convert to the reader's time zone only when you show a time, and show the zone with it: "9:30 AM PT".
- A due date with no time is a calendar day, not midnight UTC. Keep it as \`YYYY-MM-DD\`.
- "Today", "overdue" and "end of month" depend on a time zone. Decide whose (the customer's for invoices, the crew's for jobs) and pass it in explicitly.

**Why:** The team and its customers are spread across time zones, and mixed zones cause off-by-one-day bugs that are hard to find. In billing-service, payment reminders go out 7 and 14 days after the due date. A due date stored as midnight UTC became the evening before for West Coast customers, so their day-7 reminder went out a day early. The fix was to store due dates as calendar days and to work out "overdue" in each customer's time zone.

**How to apply:**
1. Never pass a date-only string like \`2026-03-01\` to \`new Date()\`: it is read as midnight UTC and shifts when shown. Keep it as a string, or use a plain-date type from a date library.
2. In tests, set the time zone (for example \`TZ=America/Los_Angeles\`) for any code that turns a time into a day.
3. When a job runs "daily" or "at month end", say in the code which time zone that means.
4. Logs stay in UTC. Convert when you read them, not when you write them.

Do: \`dueDate: "2026-03-01"\`, compared as a calendar day.
Don't: \`dueDate: new Date("2026-03-01")\`, which is the evening of February 28 in California.

Related: [[coding-conventions]], [[test-habits]].
`,
  },
  {
    id: 8,
    name: 'plain-interface-text',
    file: 'feedback_plain_interface_text.md',
    type: 'feedback',
    version: 3,
    changed: -8,
    description: 'Interface text uses plain words, sentence case and full sentences, says what happened and what to do next, and never says please.',
    subtags: ['writ'],
    body: `
Write interface text the way the team writes it everywhere: buttons, labels, messages, emails and empty screens.

- Plain words. Say "sign in", not "authenticate", and "can't", not "unable to".
- Sentence case for buttons, headings and labels: "Save changes", not "Save Changes".
- Full sentences in messages, with a full stop. Buttons and labels are not sentences and have none.
- Say what happened and what to do next. Never show a raw error code or a stack trace to a person.
- No "Please", no exclamation marks, and no blame: "That code didn't work", not "You entered an invalid code".
- Name things the way the person sees them: "job", not "work order record"; "photo", not "attachment".

**Why:** Consistent text makes the product feel like one thing, and plain words help people who read English as a second language, as many field technicians do. On Harbor Mobile, the sync error once read "Error 503: upstream unavailable". Crews thought their work was lost and entered jobs again by hand, which created duplicates. It now reads "You're offline. Your changes are saved on this phone and will send when you're back online."

**How to apply:**
1. Write for the person on their worst day: no signal, in a hurry, not sure what just happened.
2. For an error, answer two questions: what happened, and what can I do now?
3. Read the text out loud. If you wouldn't say it to someone next to you, rewrite it.
4. New or changed text goes to the team's writer for a check before release, with a screenshot of where it appears.

Do: "Photo didn't upload. It will try again when you have signal."
Don't: "Upload failed! Please try again later."

Related: [[review-checklist]].
`,
  },
  {
    id: 14,
    name: 'debugging-approach',
    file: 'feedback_debugging_approach.md',
    type: 'feedback',
    version: 2,
    changed: -22,
    description: 'Reproduce first, shrink the case, test one guess and change one thing at a time, and write down what you ruled out; fix the cause, not the symptom.',
    subtags: ['incid', 'engp'],
    body: `
When something is broken, find the cause before you change any code.

1. **Reproduce it.** Get the exact steps, the data and the environment. If you can't reproduce it, say so and collect more information instead of guessing.
2. **Shrink it.** Remove everything that isn't needed to trigger the problem, until the smallest case still fails. Turn that case into a failing test ([[test-habits]]).
3. **Test one guess at a time.** Write the guess down, decide what result would prove it wrong, then run that check.
4. **Change one thing at a time.** If you change two things and it works, you don't know which one mattered.
5. **Keep notes** of what you tried and ruled out, in the task or the pull request. The next person, often you, will need them.
6. **Fix the cause, not the symptom.** A retry, a longer timeout or a try/catch around the failing line hides a bug; it doesn't fix it.

**Why:** Harbor Mobile started crashing on some jobs (issue #8). The first guess was a slow map library, and an afternoon went into a loading delay that changed nothing. Reproducing it took ten minutes once someone asked which jobs crashed: every one had been created on a phone, and none had an address. The map preview assumed one.

**How to apply:**
- Read the whole error and stack trace before you form a guess. The line it names is usually close to the cause.
- Check what changed recently: the last release, a dependency update, a config change. \`git log\` and \`git bisect\` find a regression faster than reading code.
- When a guess turns out wrong, say so in your notes and drop it. Don't stack fixes on a wrong guess.
- If you're stuck after an hour, write up what you know and ask. Writing the summary often points to the answer by itself.

Related: [[incident-write-ups]], [[verify-before-done]].
`,
  },
  {
    id: 15,
    name: 'verify-before-done',
    file: 'feedback_verify_before_done.md',
    type: 'feedback',
    version: 1,
    changed: -5,
    description: 'Before saying a task is done, run it and check the result the way a person would, then say plainly what you checked and what you could not.',
    subtags: ['colab', 'wflow'],
    body: `
Before you say a task is done, fixed or working, check it the way the person who asked will check it.

- A passing build is not a working feature. Run the tests, then run the app and use the change.
- For a bug fix, repeat the original steps and confirm the bug is gone, not only that the new test passes.
- For a change to a screen, look at it: the empty state, a long name, a slow network, a phone-sized window.
- For a job or a script, run it on test data and look at what it wrote.

Then report what you checked, and what you could not check:

  Done. Tests pass (212 passed, 0 failed). In the simulator, the ring
  shows while a photo uploads and clears once it is sent.
  Not checked: a real phone on a slow network.

**Why:** When a teammate says "done", everyone else stops looking. On Harbor Mobile, a change to the sync timer (issue #12) was reported finished once the tests passed. It had never run on an iPhone, where the timer didn't start at all, and the crew leads found it before the team did. Five minutes in the simulator would have shown it.

**How to apply:**
1. Before you write "done", list what the person will try first, and try it.
2. If you can't run something (no device, no access, no test data), don't round it up to done. Write "Code complete, not yet tried on a phone" and say what is needed.
3. Never describe a result you didn't see. "Should work" and "works" are different reports.
4. When a check fails, include it in the report with its output, even if you fixed it right after.

Related: [[test-habits]], [[review-checklist]], [[debugging-approach]].
`,
  },
  {
    id: 16,
    name: 'incident-write-ups',
    file: 'reference_incident_write_ups.md',
    type: 'reference',
    version: 1,
    changed: -14,
    description: 'After anything that hurt customers or blocked the team, write a short blameless note within two working days, with the follow-ups as tasks that have owners.',
    subtags: ['incid', 'wflow'],
    body: `
After an incident, write a short note within two working days. An incident is anything that hurt customers or blocked the team: an outage, wrong data sent to a customer, a bad release, an afternoon of everyone's work lost.

Put it in \`docs/incidents/YYYY-MM-DD-short-name.md\` in the repo where it happened, with these parts:

1. **Summary:** two or three sentences someone outside the team could follow.
2. **Impact:** who was affected, how many, and for how long.
3. **Timeline:** times in UTC, from the first sign to the all-clear ([[dates-in-utc]]).
4. **Cause:** what broke, and why the checks we had didn't catch it.
5. **What went well:** what made it shorter or smaller.
6. **Follow-ups:** each one a task, with an owner and a due date.

**Why:** Without a note, the same incident happens twice. In billing-service, a payment reminder reached customers who had paid that morning (issue #4). The first time, it was put down to bad timing and forgotten. The second time, someone wrote it up and found the cause: reminders are queued at the start of the daily run and were never checked again before sending, so a payment that arrived during the run didn't stop one.

**How to apply:**
- Keep it blameless. Describe what the system and the process allowed, not who slipped: "The script didn't ask which database to use", not who ran it.
- Small incidents get small notes. Five lines is fine for a 20-minute outage.
- A follow-up without an owner and a date isn't a follow-up. Put each one in the tracker and link it from the note.
- Go through the open follow-ups at the next planning meeting, and keep doing so until they are all closed.

Related: [[debugging-approach]], [[ask-before-destructive-actions]].
`,
  },
  {
    id: 17,
    name: 'dependency-updates',
    file: 'feedback_dependency_updates.md',
    type: 'feedback',
    version: 1,
    changed: -28,
    description: 'Update dependencies in small groups every two weeks, give major versions their own pull request, read the changelogs, and never update one as a side effect.',
    subtags: ['engp', 'wflow'],
    body: `
Keep dependencies current with small, regular updates instead of rare big ones.

- **Every two weeks,** update one group at a time (test tools, UI libraries, the database driver), one group per pull request.
- **Patch and minor versions** can go together in a group. **Major versions** get their own pull request, with the upgrade notes linked in the description.
- **Let a new release settle** for a few days before you take it, unless it fixes a security problem that affects us. Broken releases are usually replaced within days.
- **Read the changelog** of every package in the update, and say in the pull request which changes touch code we use.
- **Commit the lockfile** with the change, and install from it in CI, so everyone runs the same versions.

**Why:** Billing-service once went eight months without updates. Catching up on the PDF library then meant three major versions at once, a changed default page size, and a week of invoices printed with the total alone on a second page. Small updates bring that kind of change in one at a time, while it is still easy to spot.

**How to apply:**
1. Before adding a dependency, check that we don't already have one that does the job, and that it is maintained: recent releases, issues that get answers.
2. Never update a dependency as a side effect of another change. If a fix needs a newer version, update it in its own pull request first.
3. After an update, run the whole suite and start the app. A clean install is not a working app ([[verify-before-done]]).
4. If an update breaks something you can't fix quickly, pin the old version, open a task with the error, and move on.

Related: [[small-pull-requests]], [[review-checklist]].
`,
  },
];

const HARBOR_PRESET: SampleMemory[] = [
  {
    id: 9,
    name: 'harbor-mobile-offline-first',
    file: 'project_harbor_mobile_offline_first.md',
    type: 'project',
    version: 3,
    changed: -20,
    description: 'Every screen works offline: read from the local store, write to the change queue in src/sync, and show the technician what is waiting to sync.',
    subtags: ['projk', 'engp'],
    body: `
Harbor Mobile is used in basements and plant rooms with no signal, so every screen has to work offline for a whole shift.

- Screens read jobs from the local store, never straight from the API. The day's jobs and parts lists are pulled once, at the start of the shift.
- Every change goes into the change queue first, as a \`QueuedChange\` in \`src/sync/queue.ts\` with a \`kind\` of \`status\`, \`note\` or \`parts\`. The queue replays in the order changes were made; \`nextToSend\` picks the oldest.
- A new kind of change gets its own \`kind\` and its own tests in \`tests/sync/queue.test.ts\`. Photos are not a kind: they have their own queue ([[harbor-mobile-photo-queue]]).
- Show the technician what is waiting to sync, on the job card. Never show a spinner that needs the network.
- If the office edited a job while the phone was offline, overwrite neither side. The conflict goes to the dispatcher (issue #3), and the job shows a banner until someone picks a version (issue #15).
- Finished jobs stay on the phone for 7 days (decision 1 in \`docs/decisions.md\`). Don't clear them at sign-out.

**Why:** Crews work where there is no signal, and a lost job note means a second visit. Beta 1 fixed notes that were lost when the app closed mid-edit, because a note was saved only when the technician tapped Done. Writing every change to the queue as it happens is what stops that from coming back.

**How to apply:**
1. For a new screen or action, work out how it behaves in flight mode before you write it, and test it that way.
2. Don't add a retry button for anything the queue already retries.
3. Read \`docs/offline-sync.md\` before you change the replay order or the conflict rules, and update it in the same pull request.
4. Background sync (issue #11) is in progress: the queue also replays every 15 minutes while the app is open. Don't add a second timer anywhere else.

Related: [[harbor-mobile-release-checks]], [[dates-in-utc]].
`,
  },
  {
    id: 10,
    name: 'harbor-mobile-photo-queue',
    file: 'project_harbor_mobile_photo_queue.md',
    type: 'project',
    version: 2,
    changed: -15,
    description: 'Photos are resized to 1600 px on the phone and upload from their own queue with the shared backoff, so a slow upload never holds up a job update.',
    subtags: ['projk'],
    body: `
Photos have their own upload queue, separate from job changes (decision 2 in \`docs/decisions.md\`: one queue per kind of change). A status change never waits for a photo.

- Resize every photo to 1600 px on its long edge before it is queued. That cuts a typical upload by about 80% (issue #5).
- A job can carry up to 12 photos. When a technician tries to add a 13th, say so in a message, not an error ([[plain-interface-text]]).
- Keep the original on the phone for 7 days, for warranty claims. Only the resized copy is uploaded.
- Retries use the change queue's backoff: 5 seconds, 30 seconds, 2 minutes, then every 10 minutes (issue #6). Don't give photos a faster retry.
- Hold photo uploads while the battery is below 15% (issue #14). Status changes and notes still go out.
- Each thumbnail shows a progress ring until its photo reaches the server (issue #7).

**Why:** Photos are large, and the network in a plant room is slow. When photos and status changes shared one queue in early testing, a technician who took 10 photos couldn't close the job until every one had uploaded, sometimes 20 minutes later. Splitting the queues fixed it, and the rule since then is that nothing a technician does waits on a photo.

**How to apply:**
1. Photo work belongs in the photo queue. Read \`docs/photo-capture.md\` first, and keep it up to date.
2. Test with 20 photos on a throttled network, as the release checklist does ([[harbor-mobile-release-checks]]).
3. If a change would make a job update wait for a photo, stop and raise it with the team before you write it.

Related: [[harbor-mobile-offline-first]].
`,
  },
  {
    id: 11,
    name: 'harbor-mobile-release-checks',
    file: 'reference_harbor_mobile_release_checks.md',
    type: 'reference',
    version: 2,
    changed: -6,
    description: 'Before a release: bump the version and write the changelog, run a shift in flight mode, upload 20 photos on a slow network, then send beta notes to the crew leads.',
    subtags: ['projk', 'wflow'],
    body: `
Before you call a Harbor Mobile build ready, work through \`docs/release-checklist.md\` in order, on a real phone as well as the simulator. Here is how to run each step.

1. **Version and changelog.** Bump the version and add \`.teamsync/changelog/v2.0.0-beta.N.md\` with Added, Changed and Fixed sections, written for crew leads, not developers.
2. **Offline run-through.** Put the phone in flight mode, open the day's jobs, change a status, add a note and parts, then close and reopen the app. Go back online and check that every change replays in order. Then edit one of those jobs from the office while the phone is offline, sync, and check that the dispatcher sees both versions.
3. **Photos on a slow network.** Queue 20 photos across three jobs, throttle the network, and check that status changes go out first and that every photo arrives exactly once.
4. **Beta notes.** Send short notes to the crew leads: what changed, what to try, and how to report a problem.

**Why:** Beta 2 passed the tests and the simulator, but the first crew to use it found that photos taken in flight mode uploaded twice when the phone came back online. Step 3 was added to the checklist the next day.

**How to apply:**
- Betas go to the internal store first, because fixes reach crews faster than through store review (decision 3 in \`docs/decisions.md\`). Open a beta to every crew only after a stable week with the crew leads (issue #16).
- Write the app store release notes from the beta changelogs (issue #17), in plain words.
- If a step fails, the build is not ready. Fix it and start again from step 2.
- Report the run with what you checked and on which phone ([[verify-before-done]]).

Related: [[harbor-mobile-offline-first]], [[harbor-mobile-photo-queue]].
`,
  },
];

const BILLING_PRESET: SampleMemory[] = [
  {
    id: 12,
    name: 'billing-money-in-cents',
    file: 'project_billing_money_in_cents.md',
    type: 'project',
    version: 2,
    changed: -45,
    description: 'Amounts are whole cents with a currency code; never use floating-point numbers for money, and add no new rounding until the rounding rule is decided.',
    subtags: ['projk', 'engp'],
    body: `
Money in billing-service is always a whole number of cents with a currency code: { "amount": 1999, "currency": "USD" }.

- Store, pass and queue amounts as integer cents. Never use floating-point numbers for money, not even in tests or fixtures.
- Every amount carries its currency. Don't add amounts in different currencies: that needs an exchange rate and a decision.
- Format an amount for people only at the edge (the invoice PDF, the reminder email), by the currency's own rules.
- Proration (issues #10 and #11) divides money. Do the math in cents and put any leftover cent on the last line, so the lines add up to the total.
- Credit notes (issue #12) are negative amounts with their own number, linked to the invoice they credit. Never change the amount on an invoice that has been sent.

**Open question:** whether to round per line or per invoice is still with the accountant (issue #8). Until it is decided, add no new rounding; call the one existing rounding function and link the issue in a comment.

**Why:** Floating-point sums drift: 0.1 + 0.2 is 0.30000000000000004. An invoice that is a cent out fails reconciliation with the bank feed, and finance then has to find the cent by hand, across every invoice in the month.

**How to apply:**
1. When you see \`parseFloat\`, \`toFixed\` or a \`number\` that holds dollars, convert it to cents where the value enters the service.
2. Test totals with amounts that don't divide evenly: 1000 cents split three ways is 333 + 333 + 334.
3. Call out any change to how money is calculated in the pull request description, so the reviewer checks it ([[review-checklist]]).

Related: [[billing-jobs-safe-to-repeat]].
`,
  },
  {
    id: 13,
    name: 'billing-jobs-safe-to-repeat',
    file: 'project_billing_jobs_safe_to_repeat.md',
    type: 'project',
    version: 3,
    changed: -10,
    description: 'A queued job can run more than once, so each checks what it already did; invoice numbers are taken in the saving transaction, never inside a job.',
    subtags: ['projk', 'engp'],
    body: `
Queued jobs in billing-service (PDF rendering, reminder emails, the month-end statement run) retry up to 3 times, so any job can run twice. Write every job so that running it again does no harm.

- Before doing the work, check whether it is already done: the PDF exists, the reminder was sent, the customer's statement for that month is there.
- Record that the work is done in the same step that does it, keyed by something stable (the invoice and the reminder day, the customer and the month), not by the job's own id.
- Check the facts again just before acting, not only when the job was queued. A reminder job re-reads the invoice and skips it if a payment arrived in the meantime (issue #4, the known issue in v0.4.0).
- A job that fails 3 times goes to the dead-letter list at \`/admin/jobs?state=dead\`. Don't retry it forever, and don't swallow its error to keep it off the list.

**Invoice numbers** are \`INV-{year}-{sequence}\`, built by \`invoiceNumber\` in \`src/numbering.ts\` with the sequence padded to five digits. Take the number in the same transaction that saves the invoice, never inside a job, so a failed job can't leave a gap (issue #6). No gaps within a year is an accounting rule, not a preference.

**Why:** A job that isn't safe to repeat sends a customer two reminders or two statements when a worker restarts, and a number taken inside a job leaves a gap when the job fails. Before this rule, finance found INV-2026-00412 missing.

**How to apply:**
1. In a new job's test, run the job twice in a row and check that the second run changes nothing.
2. Start the database and queue with \`make up\` and a worker with \`make worker\` (\`docs/runbook.md\`). Stop the worker in the middle of a job and check what the retry does.
3. The month-end run is one job per customer (issue #5). Load-test any change to it on a copy of last month's data (issue #16).
4. Read \`docs/job-queue.md\` and \`docs/invoice-numbering.md\` before you change retry rules or numbering, and update them in the same pull request.

Related: [[billing-money-in-cents]], [[debugging-approach]].
`,
  },
];

// ── Writing the files the way the real registry has them ────────────────────

/** The export's content hash: name \0 description \0 trimmed body (lib.cjs contentHash). */
export function memoryContentHash(name: string, description: string, body: string): string {
  return `sha256:${createHash('sha256').update(`${name}\0${description}\0${body.trim()}`).digest('hex')}`;
}

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function memoryText(m: SampleMemory, scopeKey: string): string {
  const scope = scopeKey === 'global' ? ['  scope: global'] : ['  scope: project', `  project: ${scopeKey}`];
  return [
    '---',
    `name: ${m.name}`,
    `id: ${m.id}`,
    `version: ${m.version}`,
    `last_modified: ${at(m.changed, 10)}`,
    `description: "${m.description}"`,
    `subtags: [${m.subtags.join(', ')}]`,
    'metadata:',
    ...scope,
    '  node_type: memory',
    `  type: ${m.type}`,
    '---',
    '',
    m.body.trim(),
    '',
  ].join('\n');
}

function scopeFiles(scopeKey: string, folder: string, manifestFile: string, memories: SampleMemory[]): SnapshotFile[] {
  const manifest = {
    memories: memories.map((m) => ({
      id: m.id,
      name: m.name,
      file: m.file,
      type: m.type,
      version: m.version,
      last_modified: at(m.changed, 10),
      hash: memoryContentHash(m.name, m.description, m.body),
    })),
  };
  return [file(`${folder}/${manifestFile}`, json(manifest)), ...memories.map((m) => file(`${folder}/${m.file}`, memoryText(m, scopeKey)))];
}

const SCOPES: Array<{ key: string; folder: string; manifest: string; memories: SampleMemory[] }> = [
  { key: 'global', folder: 'global', manifest: 'global-manifest.json', memories: GLOBALS },
  { key: HARBOR, folder: `projects/${HARBOR}`, manifest: `project-${HARBOR}-manifest.json`, memories: HARBOR_PRESET },
  { key: BILLING, folder: `projects/${BILLING}`, manifest: `project-${BILLING}-manifest.json`, memories: BILLING_PRESET },
];

const ALL = SCOPES.flatMap((s) => s.memories);

const REGISTRY_JSON = {
  next_id: Math.max(...ALL.map((m) => m.id)) + 1,
  manifests: Object.fromEntries(SCOPES.map((s) => [s.key, `${s.folder}/${s.manifest}`])),
};

/** The sample library, as a snapshot of its registry repo. */
export const DEMO_MEMORY_REGISTRY: MemoryRegistrySnapshot = {
  format: MEMORY_SNAPSHOT_FORMAT,
  owner: SAMPLE_OWNER,
  name: 'claude-memory-registry',
  ref: 'main',
  captured_at: SAMPLE_CAPTURED_AT,
  files: [
    file('registry.json', json(REGISTRY_JSON)),
    file('subtags.json', json(SUBTAGS)),
    ...SCOPES.flatMap((s) => scopeFiles(s.key, s.folder, s.manifest, s.memories)),
  ].sort((a, b) => a.path.localeCompare(b.path)),
};
