import { describe, it, expect } from "vitest";

// Wave 0 green smoke test — proves the vitest runner + jsdom env boot. No app logic.
describe("smoke", () => {
  it("runs the vitest runner", () => {
    expect(1 + 1).toBe(2);
  });
});
