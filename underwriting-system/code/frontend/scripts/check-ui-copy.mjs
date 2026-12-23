// check-ui-copy.mjs — the UI-copy voice-compliance lint (Plan 10-12, req 14).
//
// SPEC req 14 / docs/sus-design-prompt.md "Voice": all UI copy is declarative and restrained.
// "No exclamation marks. No em dashes anywhere; use commas or periods. No emoji."
//
// This lint scans FE source (src/**/*.{tsx,ts}, excluding tests + this scripts dir) for
// USER-FACING copy and FAILS (exit 1) if any contains:
//   1. an exclamation mark `!`  — SCOPED to actual copy (JSX text nodes + known copy/label
//      props), NOT code operators (`!==`, `!foo`, the non-null `x!`), so the check is precise;
//   2. an em dash (U+2014) or an en-dash-used-as-em (U+2013) — scanned in BOTH JSX text and
//      string literals (a dash literal never belongs in code; use commas/periods);
//   3. an emoji (Unicode emoji ranges) — scanned in JSX text and string literals.
//
// Run: `node scripts/check-ui-copy.mjs` / wired as `pnpm lint:copy`. Exposes runCheck() so the
// FE test suite (src/copy/uiCopy.test.ts) can assert it programmatically.
//
// No `#!` line on purpose: the test suite imports this file, and Vite's SSR transform (used by
// Vitest) only recognizes a `#!` line that ends in LF. On a CRLF checkout (Git for Windows'
// default) it moves the imports above that line, which is then a syntax error, and the suite
// fails to load.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve, sep } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FE_ROOT = resolve(__dirname, '..');
const SRC_DIR = join(FE_ROOT, 'src');

// Props whose string value is user-facing copy (the exclamation-mark scope). JSX text is also
// scoped for `!`. Anything else (a className, a selector, a regex) is NOT scanned for `!` so a
// code operator is never a false positive.
const COPY_PROPS = [
  'label',
  'text',
  'title',
  'placeholder',
  'reason',
  'message',
  'description',
  'headroomSummary',
  'riskNote',
  'aria-label',
  'aria-description',
  'alt',
  'tooltip',
  'helperText',
  'emptyState',
];

// An em dash / en dash literal — forbidden in copy AND code (use commas or periods).
const DASH_RE = /[—–]/;
// Emoji: the common Unicode emoji blocks + dingbats + transport/symbols + variation selectors.
const EMOJI_RE =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{1F1E6}-\u{1F1FF}\u{FE00}-\u{FE0F}\u{200D}]/u;
const EXCLAMATION_RE = /!/;

/** Recursively collect candidate files under src/ (.tsx/.ts), excluding tests. */
function collectFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist') continue;
      out.push(...collectFiles(full));
      continue;
    }
    if (!/\.(tsx|ts)$/.test(entry)) continue;
    if (/\.(test|spec)\.(tsx?)$/.test(entry)) continue;
    out.push(full);
  }
  return out;
}

/**
 * Strip line + block comments from a source string so dash/emoji in a code comment is not
 * flagged as UI copy (the lint targets RENDERED copy). Conservative: replaces comment bodies
 * with spaces, preserving offsets/line counts so reported line numbers stay accurate.
 */
function stripComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  let mode = 'code'; // code | line | block | sq | dq | tpl
  while (i < n) {
    const c = src[i];
    const c2 = src[i + 1];
    if (mode === 'code') {
      if (c === '/' && c2 === '/') {
        mode = 'line';
        out += '  ';
        i += 2;
        continue;
      }
      if (c === '/' && c2 === '*') {
        mode = 'block';
        out += '  ';
        i += 2;
        continue;
      }
      if (c === "'") mode = 'sq';
      else if (c === '"') mode = 'dq';
      else if (c === '`') mode = 'tpl';
      out += c;
      i += 1;
      continue;
    }
    if (mode === 'line') {
      if (c === '\n') {
        mode = 'code';
        out += c;
      } else {
        out += c === '\t' ? '\t' : ' ';
      }
      i += 1;
      continue;
    }
    if (mode === 'block') {
      if (c === '*' && c2 === '/') {
        mode = 'code';
        out += '  ';
        i += 2;
        continue;
      }
      out += c === '\n' ? '\n' : ' ';
      i += 1;
      continue;
    }
    // Inside a string literal: copy verbatim (the string-literal scan needs the content), but
    // track the closing quote (ignoring escaped quotes).
    const quote = mode === 'sq' ? "'" : mode === 'dq' ? '"' : '`';
    if (c === '\\') {
      out += c + (c2 ?? '');
      i += 2;
      continue;
    }
    if (c === quote) mode = 'code';
    out += c;
    i += 1;
  }
  return out;
}

/**
 * Run the UI-copy lint. Returns { ok, violations: [{ file, line, kind, text }] }.
 * Pure (no process.exit) so the FE test suite can assert it programmatically.
 */
export function runCheck() {
  const files = collectFiles(SRC_DIR);
  const violations = [];

  // JSX text node: text between a `>` and the next `<` that is not pure whitespace and is not a
  // JSX expression `{...}`. Captures the literal copy a user reads.
  const jsxTextRe = />([^<>{}]*[^\s<>{}][^<>{}]*)</g;
  // A string literal assigned to a copy prop: `label="..."` / `label={'...'}` / `reason: "..."`.
  const copyPropAlt = COPY_PROPS.map((p) => p.replace(/[^a-zA-Z0-9-]/g, '\\$&')).join('|');
  const copyPropRe = new RegExp(
    `(?:${copyPropAlt})\\s*[:=]\\s*\\{?\\s*(["'\`])((?:\\\\.|(?!\\1).)*)\\1`,
    'g',
  );
  // Any string literal (for the dash/emoji scan — those never belong in code).
  const anyStringRe = /(["'`])((?:\\.|(?!\1).)*)\1/g;

  for (const file of files) {
    const raw = readFileSync(file, 'utf8');
    const src = stripComments(raw);
    const rel = relative(FE_ROOT, file).split(sep).join('/');

    // Map a character offset to a 1-based line number.
    const lineStarts = [0];
    for (let k = 0; k < src.length; k++) if (src[k] === '\n') lineStarts.push(k + 1);
    const lineOf = (off) => {
      let lo = 0;
      let hi = lineStarts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (lineStarts[mid] <= off) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    };

    const push = (off, kind, text) =>
      violations.push({ file: rel, line: lineOf(off), kind, text: text.trim().slice(0, 120) });

    // --- exclamation marks: ONLY in JSX text + copy props (never code operators) ---
    for (const m of src.matchAll(jsxTextRe)) {
      const txt = m[1];
      if (EXCLAMATION_RE.test(txt)) push(m.index + 1, 'exclamation-mark', txt);
    }
    for (const m of src.matchAll(copyPropRe)) {
      const txt = m[2];
      if (EXCLAMATION_RE.test(txt)) push(m.index, 'exclamation-mark', txt);
    }

    // --- em/en dashes + emoji: JSX text AND any string literal (never valid in code) ---
    for (const m of src.matchAll(jsxTextRe)) {
      const txt = m[1];
      if (DASH_RE.test(txt)) push(m.index + 1, 'em-dash', txt);
      if (EMOJI_RE.test(txt)) push(m.index + 1, 'emoji', txt);
    }
    for (const m of src.matchAll(anyStringRe)) {
      const txt = m[2];
      if (DASH_RE.test(txt)) push(m.index, 'em-dash', txt);
      if (EMOJI_RE.test(txt)) push(m.index, 'emoji', txt);
    }
  }

  return { ok: violations.length === 0, violations };
}

// CLI entry: print each offending file:line and exit non-zero on any violation.
const invokedDirectly = resolve(process.argv[1] ?? '') === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  const { ok, violations } = runCheck();
  if (!ok) {
    console.error('UI-copy voice check FAILED (exclamation / em dash / emoji in copy, req 14):');
    for (const v of violations) {
      console.error(`  ${v.file}:${v.line}  [${v.kind}]  ${v.text}`);
    }
    console.error(
      `\n${violations.length} violation(s). UI copy is declarative and restrained:` +
        ' no exclamation marks, no em dashes (use commas or periods), no emoji.',
    );
    process.exit(1);
  }
  console.log('UI-copy voice check passed: no exclamation mark, em dash, or emoji in UI copy.');
}
