import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';

/**
 * No in-process map may leak between access codes (spec step 3): every
 * module-level Map or Set in server code is either registered with its demo
 * scope (lib/process-maps.ts) or one of the fixed lookup tables below, which
 * hold no data about anyone. A new cache fails this test until it says how it
 * behaves in the demo copy. demo-no-writes.test.ts checks that the
 * 'off-in-demo' ones stay empty through a sweep of every route.
 */

const root = path.resolve(__dirname, '..');
const SERVER_DIRS = ['lib', 'app/api', 'jobs', 'demo', 'models'];

/** Fixed lookup tables and object-keyed caches: file → names, with why each holds nothing about anyone. */
const NOT_DATA: Record<string, string[]> = {
  'lib/demo-dates.ts': ['DAY_KEYS'], // field names
  'lib/demo-db.ts': ['PER_CODE', 'CONTROL', 'CONTEXT_FREE', 'bound'], // model names; bound statics per model object
  'lib/demo-github.ts': ['COLOR_BY_LOGIN', 'NAME_BY_LOGIN'], // the fictional seeded team, fixed at build
  'lib/front-door.ts': ['HOP_BY_HOP'], // header names
  'lib/import-error.ts': ['DETAIL_IS_A_SENTENCE'], // error codes
  'lib/github-tokens.ts': ['cache'], // a WeakMap keyed by the account object itself
  'lib/github/detectSections.ts': ['BUILD_ARTIFACT_FOLDERS', 'RENDERABLE_DOT_FOLDERS'],
  'lib/github/heuristicClassification.ts': ['OUTREACH_MARKERS', 'CODING_MARKERS'],
  'lib/github/profile-schemas.ts': ['RENDERABLE_EXTENSIONLESS_NAMES'],
  'lib/github/team-sync-yml.ts': ['TOP_LEVEL_KEYS', 'VALID_RENDER_VALUES'],
  'lib/http-errors.ts': ['KNOWN_ERRORS'],
  'lib/machine-allowlist.ts': ['READ_ONLY_METHODS'],
  'lib/parseMarkdown.ts': ['TAGS_ALIASES', 'PATHS_ALIASES', 'DESC_ALIASES', 'BODY_ALIASES'],
  'lib/request-guard.ts': ['BODY_METHODS'],
  'lib/write-guard.ts': ['SAFE_METHODS'], // HTTP method names
  'models/Account.ts': ['FIRST_STAGE_ONLY'],
};

function serverFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...serverFiles(full));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

describe('in-process maps', () => {
  it('every module-level Map or Set in server code says how it behaves in the demo', () => {
    const unregistered: string[] = [];
    let registered = 0;
    for (const dir of SERVER_DIRS) {
      for (const file of serverFiles(path.join(root, dir))) {
        const rel = path.relative(root, file).split(path.sep).join('/');
        const text = readFileSync(file, 'utf8');
        const re = /^(?:export )?(?:const|let) ([A-Za-z_$][\w$]*)[^=\n]*=\s*(registerProcessMap\(|new (?:Map|Set|WeakMap)\b)/gm;
        for (const m of text.matchAll(re)) {
          if (m[2].startsWith('registerProcessMap')) {
            registered++;
            continue;
          }
          if (NOT_DATA[rel]?.includes(m[1])) continue;
          unregistered.push(`${rel}: ${m[1]}`);
        }
      }
    }
    expect(unregistered).toEqual([]);
    expect(registered).toBeGreaterThanOrEqual(14);
  });
});
