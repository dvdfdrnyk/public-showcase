import Handlebars from 'handlebars';
import { registerProcessMap } from '@/lib/process-maps';
import * as fs from 'node:fs';
import * as path from 'node:path';

// __dirname is Node's CJS magic global. esbuild bundles this file as CommonJS
// (`--platform=node` without `--format=esm`) and preserves __dirname natively.
//
// The earlier ESM-style `fileURLToPath(import.meta.url)` workaround broke the
// production build: esbuild emits `var import_meta = {}` (empty) when bundling
// CJS, so `import.meta.url` resolves to `undefined` and the module crashes at
// load time with `ERR_INVALID_ARG_TYPE`. Surfaced 2026-05-26 during Phase 16
// Tier 0 deploy; root cause was the `"type": "module"` package.json flag
// (commit abe8d74) which has since been reverted.
declare const __dirname: string;

/**
 * Phase 14 Plan 14-02 Task 02-1.
 *
 * Handlebars-based email template loader. Exports three functions:
 *
 *   - getTemplate(name)               — compiled { text, html } pair (or null)
 *   - loadTemplates()                 — explicit pre-warm at boot (production)
 *   - renderTemplate(name, vars, variant) — convenience consumed by Phase 12
 *
 * Phase 12 (per D-NEW-14-A) imports `renderTemplate` to render `digest.hbs` into
 * a Markdown body for its per-project git-digest cron. The signature is locked:
 *     renderTemplate(name: string, vars: Record<string, unknown>, variant: 'text' | 'html'): string
 *
 * D-20 local-dev hot-reload: in NODE_ENV !== 'production', re-reads files on every
 * getTemplate call. In production, caches at first call.
 *
 * M-5: registers the `eq` helper at module-load time (BEFORE any compile), so
 * digest.hbs's {{#unless (eq threadCount 1)}}s{{/unless}} plural form compiles.
 */

// M-5: register helpers at module-load time, BEFORE any compile.
// Idempotent — calling registerHelper twice with same name overwrites.
Handlebars.registerHelper('eq', (a: unknown, b: unknown) => a === b);

const TEMPLATES_DIR = path.join(__dirname);
const PARTIALS_DIR = path.join(TEMPLATES_DIR, '_partials');

export interface CompiledTemplatePair {
  text: (vars: Record<string, unknown>) => string;
  html: (vars: Record<string, unknown>) => string;
}

const cache = registerProcessMap('email.templateCache', 'shared', new Map<string, CompiledTemplatePair>());
let partialsRegistered = false;

function registerPartialsOnce(): void {
  if (partialsRegistered && process.env.NODE_ENV === 'production') return;

  // In production, register once. In dev, re-register on each call (allows partial edits to hot-reload).
  if (!fs.existsSync(PARTIALS_DIR)) {
    partialsRegistered = true;
    return;
  }

  const files = fs.readdirSync(PARTIALS_DIR).filter((f) => f.endsWith('.hbs'));
  for (const file of files) {
    const name = file.replace(/\.hbs$/, '');
    const source = fs.readFileSync(path.join(PARTIALS_DIR, file), 'utf8');
    Handlebars.registerPartial(name, source);
  }
  partialsRegistered = true;
}

function compileTemplatePair(name: string): CompiledTemplatePair | null {
  const textPath = path.join(TEMPLATES_DIR, `${name}.hbs`);
  const htmlPath = path.join(TEMPLATES_DIR, `${name}.html.hbs`);

  if (!fs.existsSync(textPath)) return null;

  const textSource = fs.readFileSync(textPath, 'utf8');
  const textCompiled = Handlebars.compile(textSource);

  let htmlCompiled: HandlebarsTemplateDelegate;
  if (fs.existsSync(htmlPath)) {
    const htmlSource = fs.readFileSync(htmlPath, 'utf8');
    htmlCompiled = Handlebars.compile(htmlSource);
  } else {
    // Fallback: use the text template for the html variant.
    htmlCompiled = textCompiled;
  }

  return {
    text: (vars: Record<string, unknown>) => textCompiled(vars),
    html: (vars: Record<string, unknown>) => htmlCompiled(vars),
  };
}

/**
 * Look up a compiled template by name. Returns null if the `.hbs` file does not exist.
 *
 * In `NODE_ENV !== 'production'`, re-reads files on every call (D-20 hot-reload).
 * In production, caches at first call.
 */
export function getTemplate(name: string): CompiledTemplatePair | null {
  registerPartialsOnce();

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd && cache.has(name)) {
    return cache.get(name) ?? null;
  }

  const compiled = compileTemplatePair(name);
  if (compiled && isProd) {
    cache.set(name, compiled);
  }
  return compiled;
}

/**
 * Explicit pre-warm at boot — production callers invoke this once at startup
 * to surface template parse errors immediately (rather than at first send).
 */
export function loadTemplates(): void {
  registerPartialsOnce();
  if (!fs.existsSync(TEMPLATES_DIR)) return;
  const files = fs.readdirSync(TEMPLATES_DIR).filter(
    (f) => f.endsWith('.hbs') && !f.endsWith('.html.hbs'),
  );
  for (const file of files) {
    const name = file.replace(/\.hbs$/, '');
    const compiled = compileTemplatePair(name);
    if (compiled) cache.set(name, compiled);
  }
}

/**
 * D-NEW-14-A convenience export. Phase 12 imports this signature directly.
 *
 * Signature is locked: `renderTemplate(name: string, vars: Record<string, unknown>, variant: 'text' | 'html'): string`
 */
export function renderTemplate(name: string, vars: Record<string, unknown>, variant: 'text' | 'html'): string {
  const compiled = getTemplate(name);
  if (!compiled) throw new Error('Template not found: ' + name);
  return compiled[variant](vars);
}

/** Test-only helper: reset the cache between tests. */
export function _resetTemplateCache(): void {
  cache.clear();
  partialsRegistered = false;
}
