/**
 * Path checks read the decoded, normalized path as well as the raw one.
 *
 * The router resolves a path its own way (it decodes percent-escapes, and a
 * proxy or browser in front may fold `\` into `/` or drop `.` segments), so a
 * rule that compares only the raw text can be stepped around:
 * `/api/auth/%67ithub/start`, `/api//machine/token` or `/api/x/../machine/token`
 * name a blocked route without matching its text. normalizePath reads the path
 * the way any of them might:
 *
 * - percent-decoded, up to 4 rounds (stopping at the first that changes
 *   nothing or does not decode);
 * - `\` read as `/`;
 * - repeated slashes collapsed;
 * - `.` and `..` segments resolved (never above the root);
 * - no trailing slash (except the root itself).
 *
 * Callers check both forms, each in its safe direction: a block applies when
 * EITHER form matches (anyForm); a path is public, exempt or always-real only
 * when BOTH forms are (everyForm).
 */

const MAX_DECODE_ROUNDS = 4;

export function normalizePath(raw: string): string {
  let path = raw;
  for (let round = 0; round < MAX_DECODE_ROUNDS; round++) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      break;
    }
    if (decoded === path) break;
    path = decoded;
  }
  path = path.replace(/\\/g, '/');
  const out: string[] = [];
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      out.pop();
      continue;
    }
    out.push(segment);
  }
  return `/${out.join('/')}`;
}

/** The raw path and its normalized form (one entry when they are the same). */
export function pathForms(raw: string): string[] {
  const normalized = normalizePath(raw);
  return normalized === raw ? [raw] : [raw, normalized];
}

/** True when the rule matches either form: use it for blocks and limits. */
export function anyForm(raw: string, rule: (path: string) => boolean): boolean {
  return pathForms(raw).some(rule);
}

/** True only when the rule matches both forms: use it for exemptions. */
export function everyForm(raw: string, rule: (path: string) => boolean): boolean {
  return pathForms(raw).every(rule);
}
