// check-tokens.mjs — the design-system token-compliance lint (Plan 10-12, req 14).
//
// SPEC req 14 acceptance: "no color or font outside the token block appears in the built UI."
// The token block is the design-system token DEFINITIONS: the CSS variables in src/index.css
// and the Tailwind color/font mapping in tailwind.config.ts (the SoT, per docs/sus-design-prompt.md).
// Every other file must drive color/font from those tokens (the Tailwind token classes /
// the CSS vars), NEVER a raw literal.
//
// This lint scans src/**/*.{tsx,ts,css} (plus tailwind is the definer, excluded) and FAILS
// (exit 1) if it finds, OUTSIDE the token-defining files:
//   1. a raw hex color  (#RGB | #RGBA | #RRGGBB | #RRGGBBAA), or
//   2. a font-family / fontFamily declaration naming a font other than the two permitted
//      families (Playfair Display, Inter) plus their generic fallbacks (system-ui, Georgia,
//      serif, sans-serif). The bare word "Inter" is NOT scanned (it collides with `interface`):
//      only explicit font-family declarations are inspected, matching the req-14 intent.
//
// Run: `node scripts/check-tokens.mjs` / wired as `pnpm lint:tokens`. Exposes runCheck()
// so the FE test suite (src/copy/uiCopy.test.ts) can assert it programmatically.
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

// The token-DEFINING files: the only place a color/font literal is allowed (they ARE the block).
const TOKEN_DEFINERS = new Set([
  resolve(FE_ROOT, 'src', 'index.css'),
  resolve(FE_ROOT, 'tailwind.config.ts'),
]);

// A raw hex color literal. \b boundaries so a 6+ hex run is caught; 3/4/6/8 digit forms.
const HEX_RE = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g;

// A font-family declaration: CSS `font-family: <value>;` or JS `fontFamily: <value>`.
const FONT_DECL_RE = /font-?family\s*:\s*([^;}\n]+)/gi;

// The permitted font tokens (the two families + their generic fallbacks). A declaration whose
// value references ONLY these is compliant; anything else is an out-of-block font literal.
const ALLOWED_FONT_TOKENS = [
  'playfair display',
  'inter',
  'system-ui',
  'georgia',
  'serif',
  'sans-serif',
  'monospace',
  'ui-sans-serif',
  'ui-serif',
  // Tailwind token-class references resolve to var()/theme tokens, allowed:
  'var(',
  'theme(',
  'inherit',
  'initial',
  'unset',
];

/** Recursively collect candidate files under src/ (.tsx/.ts/.css), excluding tests. */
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
    if (!/\.(tsx|ts|css)$/.test(entry)) continue;
    // Exclude test files + this scripts dir (the lints themselves carry sample literals).
    if (/\.(test|spec)\.(tsx?|css)$/.test(entry)) continue;
    out.push(full);
  }
  return out;
}

/** A font-family value is compliant iff every token in it is in the allow-list. */
function fontValueIsAllowed(value) {
  // Split on commas, strip quotes/whitespace, lowercase.
  const tokens = value
    .split(',')
    .map((t) => t.replace(/["']/g, '').trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.every((tok) =>
    ALLOWED_FONT_TOKENS.some((allowed) =>
      allowed.endsWith('(') ? tok.startsWith(allowed) : tok === allowed,
    ),
  );
}

/**
 * Run the token lint. Returns { ok, violations: [{ file, line, kind, text }] }.
 * Pure (no process.exit) so the FE test suite can assert it programmatically.
 */
export function runCheck() {
  const files = collectFiles(SRC_DIR);
  const violations = [];

  for (const file of files) {
    if (TOKEN_DEFINERS.has(resolve(file))) continue;
    const text = readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    const rel = relative(FE_ROOT, file).split(sep).join('/');

    lines.forEach((line, i) => {
      // 1. Raw hex color.
      for (const m of line.matchAll(HEX_RE)) {
        violations.push({
          file: rel,
          line: i + 1,
          kind: 'raw-hex-color',
          text: m[0],
        });
      }
      // 2. font-family declaration naming a non-token font.
      for (const m of line.matchAll(FONT_DECL_RE)) {
        const value = m[1].trim();
        if (!fontValueIsAllowed(value)) {
          violations.push({
            file: rel,
            line: i + 1,
            kind: 'non-token-font',
            text: `font-family: ${value}`,
          });
        }
      }
    });
  }

  return { ok: violations.length === 0, violations };
}

// CLI entry: print each offending file:line and exit non-zero on any violation.
const invokedDirectly = resolve(process.argv[1] ?? '') === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  const { ok, violations } = runCheck();
  if (!ok) {
    console.error('Token-compliance check FAILED (color/font outside the token block, req 14):');
    for (const v of violations) {
      console.error(`  ${v.file}:${v.line}  [${v.kind}]  ${v.text}`);
    }
    console.error(
      `\n${violations.length} violation(s). Colors/fonts must come from the design-system tokens` +
        ' (the Tailwind token classes / the CSS vars in src/index.css), not raw literals.',
    );
    process.exit(1);
  }
  console.log('Token-compliance check passed: no color or font outside the token block.');
}
