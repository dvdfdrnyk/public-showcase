/**
 * Every input limit in the app, in one place: the routes check against these
 * values, the Mongoose schemas carry the same `maxlength` and array caps, and
 * the browser fields take their `maxLength`, `min`/`max` and `pattern` from
 * here too. Change a limit here and every layer moves with it.
 *
 * No imports, so the browser can use it. Each value is chosen from what the
 * field means, and none is below what the live data already holds (the
 * 2026-12-20 backup: the longest project body was 1,792 characters, a
 * description 945, a todo 155, an avatar URL 53; at most 11 paths on a
 * project, 8 todos with up to 7 subtodos; no threads yet).
 */

/** Text lengths, in characters (UTF-16 units, what `String#length` and `maxLength` count). */
export const TEXT = {
  /** A member's display name, after normalizing (lib/display-name.ts). */
  displayName: 64,
  /** The raw name a route reads before normalizing it (NFKC can shrink it). */
  displayNameRaw: 256,
  projectTitle: 120,
  projectDescription: 5_000,
  /** A project's markdown body. */
  projectBody: 20_000,
  /** A thread's markdown body. */
  threadBody: 20_000,
  replyBody: 10_000,
  /** A thread's summary line, typed or generated. */
  synopsis: 2_000,
  tagLabel: 40,
  /** Tag slugs are derived from the label, so they are never longer. */
  tagSlug: 40,
  changelogLabel: 40,
  /** A project's free-form classification (GitHub import). */
  classification: 40,
  /** A heading or task id a member claims on a project. */
  sectionHeading: 200,
  /** One task, subtask or child-section title. */
  todoText: 500,
  /** GitHub's own limits for issues and labels. */
  issueTitle: 256,
  issueBody: 65_536,
  issueLabel: 50,
  /** A commit message the app sends to GitHub. */
  commitMessage: 1_000,
  /** Who a demo access code is for (Settings → Demo access). */
  demoLabel: 80,
  shareTitle: 256,
  shareBody: 65_536,
  /** A file name the host accepts into the module repo. */
  shareFilename: 128,
  /** The host's reason when declining a shared module. */
  shareReason: 2_000,
  /** Search and filter boxes (never stored). */
  search: 100,
  email: 254,
  /** Any URL. */
  url: 2_048,
  /** An avatar: the app's own `/api/files/<id>` or GitHub's avatar host. */
  avatarUrl: 512,
  /** A pasted `https://github.com/<owner>/<repo>` address. */
  repoUrl: 200,
  /** A path inside a repository (matches isSafeRepoPath). */
  repoPath: 1_024,
  /** A tracked folder on the server (lib/tracked-paths.ts). */
  trackedPath: 1_024,
  /** An issue's context-file path. */
  contextPath: 512,
  /** A memory registry file the preview asks for. */
  registryFile: 256,
  /** A module id (`publisher.name`, the share route's limit). */
  moduleId: 100,
  /** A module version (`major.minor.patch`). */
  moduleVersion: 32,
  /** A module source URL as stored. */
  moduleSourceUrl: 2_048,
  /** A scaffold file's content in the migrate wizard (characters). */
  scaffoldFile: 100_000,
  /** An uploaded file's stored name. */
  uploadFilename: 200,
  /** The route a request log row keeps. */
  logRoute: 256,
  /** An access code as typed, `XXXX-XXXX`. */
  accessCode: 9,
  /** The most a raw access code may hold before normalizing (spaces, a pasted space or two). */
  accessCodeRaw: 16,
  /** Single-line text the server echoes into an audit row (error text, third-party values). */
  auditText: 2_000,
  /** A notification's title (built from a name and a project title) and its excerpt. */
  notificationTitle: 300,
  notificationBody: 140,
  /** A client address as stored (the longest IPv6 text form is 45). */
  ipAddress: 45,
} as const;

/** How many items a list may hold. */
export const COUNT = {
  tagsPerProject: 20,
  /** Top-level tasks on a project. */
  todosTopLevel: 200,
  /** Subtasks under one task, child sections under one task, subtasks under one child section. */
  todosNested: 100,
  /** Every task, subtask and child section of one project, together. */
  todoNodes: 2_000,
  repliesPerThread: 500,
  /** Claimed headings and tasks on one project (one per heading or task id). */
  sectionClaims: 2_000,
  pinnedProjects: 50,
  todayProjects: 50,
  followedProjects: 200,
  issueLabels: 20,
  /** GitHub allows 10 assignees per issue. */
  issueAssignees: 10,
  contextFiles: 100,
  imagesPerReply: 3,
  trackedPaths: 20,
  moduleInstallsPerAccount: 50,
  synopsisHistory: 50,
  /** GitHub repos one link lookup may ask about (`/api/github/repo-projects`, v2.0.10 row 8). */
  repoLookup: 20,
} as const;

/** Number ranges (inclusive). */
export const RANGE = {
  /** A list page number (`?page`). */
  page: { min: 1, max: 1_000 },
  /** Items per list page (`?per_page`). */
  perPage: { min: 1, max: 100 },
  changelogCadenceDays: { min: 1, max: 365 },
  /** The years a date field accepts. */
  year: { min: 2000, max: 2100 },
  /** Projects the preloader warms per run (Settings → Preload). */
  preloadProjects: { min: 1, max: 50 },
  /** An issue number in a path (GitHub's are positive 32-bit integers). */
  issueNumber: { min: 1, max: 2_147_483_647 },
} as const;

/**
 * The shortest actual time a closed issue may record, in any unit, and the
 * step the Close Issue field moves in. The server refuses less than `min`;
 * the step is the browser field's only (any value of at least `min` is kept).
 */
export const ACTUAL_TIME = { min: 0.25, step: 0.25 } as const;

/** The longest estimate or actual time per unit (an issue's frontmatter). */
export const TIME_UNIT_MAX = { hours: 2_000, days: 365, weeks: 104, months: 24 } as const;
export type TimeUnit = keyof typeof TIME_UNIT_MAX;

/**
 * Sizes in bytes, decimal, so the number a message states is the number
 * enforced ("1 MB" is 1,000,000 bytes).
 */
export const BYTES = {
  /** A repo file the editor reads or writes (also the read cap, lib/github/cache.ts). */
  repoFile: 1_000_000,
  /** POST /api/auth/code carries one short code. */
  accessCodeBody: 1_024,
  image: 5_000_000,
  /** Everything one account has uploaded and kept. */
  uploadQuotaPerAccount: 200_000_000,
  /** A project `.md` file imported into the project form. */
  projectImportFile: 1_000_000,
  /** A task list `.md` file imported into Tasks. */
  todoImportFile: 256_000,
} as const;

/** How long things are kept. */
export const KEEP = {
  /** An upload no reply or avatar uses is removed after this long. */
  unattachedUploadMs: 24 * 60 * 60_000,
  /** The demo's write log (demo_control.demo_actions). */
  demoActionDays: 90,
} as const;

// ---------------------------------------------------------------------------
// Checks shared by the browser and the server.

/**
 * Characters single-line text may not hold: C0 and C1 controls (newline and
 * tab included), the zero-width space, the direction marks and overrides
 * (U+200E-U+200F, U+202A-U+202E, U+2066-U+2069), the line and paragraph
 * separators, the word joiner and the byte-order mark. They hide or reorder
 * what other members see. The zero-width joiners U+200C and U+200D stay
 * allowed: emoji sequences and some scripts need them.
 */
const SINGLE_LINE_FORBIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2060\u2066-\u2069\ufeff]/;

/** True when `text` holds a character single-line text may not hold. */
export function hasForbiddenCharacters(text: string): boolean {
  return SINGLE_LINE_FORBIDDEN.test(text);
}

/** The forbidden characters that only break a line or indent it. */
const LINE_BREAKING = /[\t\n\r\u000b\u000c\u0085\u2028\u2029]/g;
const SINGLE_LINE_FORBIDDEN_ALL = new RegExp(SINGLE_LINE_FORBIDDEN.source, 'g');

/**
 * `text` made fit for a single line instead of refused: tabs and line breaks
 * become spaces, every other forbidden character is removed. For text a member
 * may have pasted or imported long ago (a task list is saved whole on every
 * change, so one stray tab must not block it).
 */
export function toSingleLine(text: string): string {
  return text.replace(LINE_BREAKING, ' ').replace(SINGLE_LINE_FORBIDDEN_ALL, '');
}

/**
 * A real calendar date `YYYY-MM-DD` within RANGE.year: `2026-02-31` and
 * `0001-01-01` are refused.
 */
export function isRealDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (y < RANGE.year.min || y > RANGE.year.max) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** The first and last day a date field accepts, for `<input type="date" min max>`. */
export const DATE_MIN = `${RANGE.year.min}-01-01`;
export const DATE_MAX = `${RANGE.year.max}-12-31`;

/** An ISO 8601 timestamp (as `Date#toISOString` writes it, or a date) within RANGE.year. */
export function isTimestampInRange(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 40) return false;
  if (!/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(value)) return false;
  // The calendar date itself must exist: Date.parse rolls 2026-02-31 over to 3 March.
  if (!isRealDate(value.slice(0, 10))) return false;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return false;
  const year = new Date(ms).getUTCFullYear();
  return year >= RANGE.year.min && year <= RANGE.year.max;
}

/** A MongoDB ObjectId in its 24-hex form. */
export function isObjectIdHex(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-fA-F]{24}$/.test(value);
}

/**
 * A whole number written plainly (`12`, not `1e3`, `0x10`, ` 12 ` or `12.0`)
 * within [min, max]; null otherwise.
 */
export function parseWholeNumber(raw: unknown, range: { min: number; max: number }): number | null {
  if (typeof raw !== 'string' || !/^[0-9]{1,16}$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= range.min && n <= range.max ? n : null;
}

/** UTF-8 size of a string, in bytes. */
export function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

// ---------------------------------------------------------------------------
// URL values: allowlists. Every value that can appear in a URL is checked
// against the characters it may hold (an allowlist, never a list of bad ones)
// and a length cap, before any route or page code runs (lib/url-allowlist.ts),
// and again in the route. Each pattern is what the value's generator makes:
// project and tag slugs come from lib/slugify.ts (lowercase letters, digits,
// hyphens), ids from MongoDB (24 hex digits), code ids from lib/demo-codes.ts,
// module ids from a manifest's own pattern (lib/modules/manifest.ts).

/** The longest project slug: a title (up to 200 before today's 120) plus a "-N" suffix. */
export const PROJECT_SLUG_MAX = 240;

/** Path-segment patterns (each tested against the decoded segment). */
export const URL_SEGMENT = {
  /** A MongoDB id. */
  objectId: /^[0-9a-fA-F]{24}$/,
  /** A project, by id or by slug. */
  projectRef: /^(?:[0-9a-fA-F]{24}|[a-z0-9-]{1,240})$/,
  /** A GitHub issue or the module repo's inbox number (also within RANGE.issueNumber). */
  issueNumber: /^[1-9][0-9]{0,9}$/,
  /** A module id: `publisher.name` (MODULE_ID_PATTERN), at most TEXT.moduleId (100). */
  moduleId: /^(?=.{1,100}$)[a-z0-9]+(?:\.[a-z0-9-]+)+$/,
  /** A demo access code's id (16 base32 letters when drawn; isCodeId's form). */
  codeId: /^[a-z0-9]{1,40}$/,
  /** A tag slug, including those saved before the 40-character limit. */
  tagSlug: /^[a-z0-9-]{1,100}$/,
  /** A task id: an ObjectId or a client-made UUID. */
  todoId: /^[A-Za-z0-9_-]{1,64}$/,
  /** An account id, or an email address in a host-only admin path (at most TEXT.email). */
  accountOrEmail: /^(?:[0-9a-fA-F]{24}|(?=.{3,254}$)[A-Za-z0-9.!#$%&'*+=?^_`{|}~-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)$/,
} as const;

export type UrlSegmentKind = keyof typeof URL_SEGMENT;

/**
 * A file or note path in a query (`?path`, `?file`, `?target`): letters and
 * digits in any script, spaces, and the punctuation file names use. No control,
 * direction or invisible characters, no backslash, quotes or angle brackets.
 * isSafeRepoPath (or the route's own rule) still applies on top.
 */
const PATH_CHARACTERS = /^[\p{L}\p{M}\p{N} ._~()[\]{},'&+@=!#$%^;:|/-]+$/u;
/** A path value of at most `max` characters (the same TEXT limit its route enforces). */
const pathValue = (max: number) => (value: string) => value.length <= max && PATH_CHARACTERS.test(value);
/** The characters of a same-site path and query. */
const RETURN_PATH_CHARACTERS = /^\/[A-Za-z0-9._~!$&'()*+,;=:@%/?-]*$/;
/** The characters of an email address, typed in part or whole. */
const EMAIL_CHARACTERS = /^[A-Za-z0-9.!#$%&'*+=?^_`{|}~@-]+$/;
/** A short code-like value: an enum, a flag, a tab name. */
const WORD_VALUE = /^[a-z0-9_-]{1,64}$/;
/** An id-like value: an ObjectId, a UUID, a GitHub id. */
const ID_VALUE = /^[A-Za-z0-9_-]{1,64}$/;
/**
 * A GitHub repo as `owner/name`: GitHub's owner rule (letters, digits and
 * single inner hyphens, 1-39) and repo-name rule (letters, digits, `.`, `_`,
 * `-`, 1-100, never `.` or `..`), as lib/github/repo-name.ts checks them again.
 */
const REPO_VALUE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}\/(?!\.\.?$)[A-Za-z0-9._-]{1,100}$/;

/**
 * Query values the app reads, by name. A name not listed here is not read by
 * any route or page (Next.js's own, like `_rsc`, pass untouched). A value that
 * doesn't match is refused like a bad path segment.
 */
export const URL_QUERY: Readonly<Record<string, RegExp | ((value: string) => boolean)>> = {
  page: /^[0-9]{1,4}$/,
  per_page: /^[0-9]{1,3}$/,
  days: /^[0-9]{1,3}$/,
  date: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  /** A repo path (the longest any route takes: TEXT.repoPath; the context-file route takes TEXT.contextPath). */
  path: pathValue(TEXT.repoPath),
  /** A memory registry file (the registry route's TEXT.registryFile). */
  file: pathValue(TEXT.registryFile),
  /** A wikilink target (the resolve route's TEXT.contextPath). */
  target: pathValue(TEXT.contextPath),
  branch: /^(?!-)[A-Za-z0-9._/-]{1,255}$/,
  /** A same-site path and query, at most TEXT.url (safeReturnPath checks it again). */
  return_to: (value: string) => value.length <= TEXT.url && RETURN_PATH_CHARACTERS.test(value),
  /** The inbox's open/closed/all, or the signed GitHub sign-in state (base64url parts). */
  state: /^[A-Za-z0-9_.-]{1,4096}$/,
  /** GitHub's sign-in code. */
  code: /^[A-Za-z0-9_-]{1,64}$/,
  error: WORD_VALUE,
  tab: WORD_VALUE,
  type: WORD_VALUE,
  status: WORD_VALUE,
  tracking_mode: WORD_VALUE,
  event_type: WORD_VALUE,
  include: WORD_VALUE,
  read: WORD_VALUE,
  refresh: WORD_VALUE,
  hydrate: WORD_VALUE,
  force: WORD_VALUE,
  force_logout: WORD_VALUE,
  contributed_by: ID_VALUE,
  edit: ID_VALUE,
  child_issue_id: ID_VALUE,
  /** The issue a project page opens on its Inbox tab (`?tab=inbox&issue=N`): an issue number in range. */
  issue: (value: string) => isUrlSegment('issueNumber', value),
  /** A repo the link lookup asks about (`/api/github/repo-projects?repo=owner/name`, repeated). */
  repo: REPO_VALUE,
  /** A tag filter: a tag slug, by the same rule as the tag path segment. */
  tags: (value: string) => URL_SEGMENT.tagSlug.test(value),
  /** The email-failures filter: the characters of an address, at most TEXT.email. */
  recipient: (value: string) => value.length <= TEXT.email && EMAIL_CHARACTERS.test(value),
  /** Free text, at most TEXT.search (the browser's search boxes stop there too): any script, no control or invisible characters. */
  search: (value: string) => value.length <= TEXT.search && !hasForbiddenCharacters(value),
};

/** Whether a decoded path segment fits its kind (issue numbers also within RANGE.issueNumber). */
export function isUrlSegment(kind: UrlSegmentKind, value: string): boolean {
  if (!URL_SEGMENT[kind].test(value)) return false;
  return kind === 'issueNumber' ? Number(value) <= RANGE.issueNumber.max : true;
}

/**
 * Whether a decoded query value fits its name's rule (true for names the app
 * doesn't read, and for an empty value, which every route treats as absent).
 */
export function isUrlQueryValue(name: string, value: string): boolean {
  const rule = Object.prototype.hasOwnProperty.call(URL_QUERY, name) ? URL_QUERY[name] : undefined;
  if (!rule || value === '') return true;
  return typeof rule === 'function' ? rule(value) : rule.test(value);
}

// ---------------------------------------------------------------------------
// Wording. One message per kind of limit, in the form the project form already
// uses ("Title must be 200 characters or fewer.", "A project can have at most
// 50 tags."), so every field over its limit reads the same.

/** "Title must be 120 characters or fewer." */
export function tooLongMessage(field: string, max: number): string {
  return `${field} must be ${max.toLocaleString('en-US')} characters or fewer.`;
}

/** "A project can have at most 20 tags." */
export function tooManyMessage(owner: string, max: number, items: string): string {
  return `${owner} can have at most ${max.toLocaleString('en-US')} ${items}.`;
}
