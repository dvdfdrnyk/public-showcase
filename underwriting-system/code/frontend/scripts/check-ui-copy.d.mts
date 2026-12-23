// Type declarations for check-ui-copy.mjs (Plan 10-12, req 14). The lint is plain .mjs so it
// runs directly via `node` / `pnpm lint:copy` with no build step; this sibling .d.mts gives
// `tsc` + vitest the runCheck() signature when src/copy/uiCopy.test.ts imports it.

/** One detected req-14 violation: the offending file, line, kind, and the offending text. */
export interface LintViolation {
  file: string;
  line: number;
  kind: string;
  text: string;
}

/** The result of a lint run: ok=true when no violation, else the list of violations. */
export interface LintResult {
  ok: boolean;
  violations: LintViolation[];
}

/** Scan src/ for exclamation marks / em dashes / emoji in UI copy (req 14). */
export declare function runCheck(): LintResult;
