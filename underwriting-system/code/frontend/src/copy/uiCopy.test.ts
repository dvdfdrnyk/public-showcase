import { describe, it, expect } from "vitest";
import { runCheck as runCopyCheck } from "../../scripts/check-ui-copy.mjs";
import { runCheck as runTokenCheck } from "../../scripts/check-tokens.mjs";

// uiCopy.test.ts — the req-14 design-system + voice compliance GATE, run inside the FE test
// suite (Plan 10-12, Task 2). It imports the two standalone lints and asserts they pass against
// the CURRENT src/, so a regression (an exclamation mark / em dash / emoji in copy, or a raw
// color/font outside the token block) fails `pnpm test`, not just the dedicated lint scripts.
//
// The lints expose a pure runCheck() returning { ok, violations } so this suite can assert the
// gate without spawning a subprocess. The same scripts also run as `pnpm lint:copy` /
// `pnpm lint:tokens` (and via the `check` script) for the build/CI pipeline.

describe("req-14 UI-copy voice compliance", () => {
  it("no exclamation mark, em dash, or emoji in UI copy", () => {
    const { ok, violations } = runCopyCheck();
    if (!ok) {
      // Surface the offending file:line in the failure message for a fast fix.
      const detail = violations
        .map((v) => `${v.file}:${v.line} [${v.kind}] ${v.text}`)
        .join("\n");
      throw new Error(`UI-copy voice violations (req 14):\n${detail}`);
    }
    expect(ok).toBe(true);
  });
});

describe("req-14 design-system token compliance", () => {
  it("no color or font outside the token block", () => {
    const { ok, violations } = runTokenCheck();
    if (!ok) {
      const detail = violations
        .map((v) => `${v.file}:${v.line} [${v.kind}] ${v.text}`)
        .join("\n");
      throw new Error(`Token-compliance violations (req 14):\n${detail}`);
    }
    expect(ok).toBe(true);
  });
});
