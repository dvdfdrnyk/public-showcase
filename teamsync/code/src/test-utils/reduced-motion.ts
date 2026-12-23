/**
 * The reduced-motion setting jsdom tests run with (src/test/setup-reduced-motion.ts).
 *
 * jsdom has no `matchMedia`. The setup file gives every jsdom test file one
 * that reports `prefers-reduced-motion: reduce`, so transitions are instant
 * and components unmount at once, as the tests written before the v2.0.10
 * motion pass expect. Every other media query reports no match, as when
 * `matchMedia` was missing.
 *
 * A test that needs motion calls `setReducedMotion(false)`; the setup file
 * puts it back to reduce after each test. A test that stubs `matchMedia`
 * itself (`vi.stubGlobal`) replaces this one until `vi.unstubAllGlobals()`.
 */

let reduce = true;
const listeners = new Set<(event: MediaQueryListEvent) => void>();

function isMotionQuery(query: string): boolean {
  return query.includes('prefers-reduced-motion');
}

/** What the query reports under the current setting. */
function evaluate(query: string): boolean {
  if (!isMotionQuery(query)) return false;
  // framer asks "(prefers-reduced-motion)"; the app asks "(prefers-reduced-motion: reduce)".
  return query.includes('no-preference') ? !reduce : reduce;
}

/** Sets the reduced-motion setting for the rest of the current test, telling any listener. */
export function setReducedMotion(on: boolean): void {
  if (reduce === on) return;
  reduce = on;
  for (const listener of [...listeners]) listener({ matches: on } as MediaQueryListEvent);
}

/** The setting the current test runs with. */
export function reducedMotionForTests(): boolean {
  return reduce;
}

/** A `window.matchMedia` that answers the reduced-motion queries from the setting above. */
export function testMatchMedia(query: string): MediaQueryList {
  const motion = isMotionQuery(query);
  const own = new Set<(event: MediaQueryListEvent) => void>();
  const add = (listener: (event: MediaQueryListEvent) => void) => {
    if (!motion) return;
    own.add(listener);
    listeners.add(listener);
  };
  const remove = (listener: (event: MediaQueryListEvent) => void) => {
    own.delete(listener);
    listeners.delete(listener);
  };
  return {
    media: query,
    get matches() {
      return evaluate(query);
    },
    onchange: null,
    addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) =>
      add(listener as (event: MediaQueryListEvent) => void),
    removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) =>
      remove(listener as (event: MediaQueryListEvent) => void),
    addListener: (listener: ((event: MediaQueryListEvent) => void) | null) => {
      if (listener) add(listener);
    },
    removeListener: (listener: ((event: MediaQueryListEvent) => void) | null) => {
      if (listener) remove(listener);
    },
    dispatchEvent: () => false,
  } as unknown as MediaQueryList;
}

/** Back to the default (reduce) and no listeners; the setup file runs it after each test. */
export function resetReducedMotion(): void {
  reduce = true;
  listeners.clear();
}
