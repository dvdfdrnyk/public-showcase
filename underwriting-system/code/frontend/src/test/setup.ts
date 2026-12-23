// Vitest global setup — adds @testing-library/jest-dom matchers (toBeInTheDocument, etc.)
// to expect() for every spec. Referenced by vitest.config.ts setupFiles.
import "@testing-library/jest-dom";

// jsdom does not implement ResizeObserver, which recharts' ResponsiveContainer requires
// (the merchant-profile revenue chart, screen 5). A no-op polyfill lets the chart mount in
// the render tests; chart geometry is not asserted (visual fidelity is the human checkpoint).
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}
