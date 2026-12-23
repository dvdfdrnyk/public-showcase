/**
 * Vitest setup file: jsdom's localStorage and sessionStorage on every Node version.
 *
 * Node 25 and newer define their own global `localStorage` and `sessionStorage`. Unless Node
 * starts with `--localstorage-file`, both read as undefined (with an ExperimentalWarning).
 * Vitest's jsdom environment copies the jsdom window's properties onto the global, but it skips
 * any name the global already has unless that name is on Vitest's own list, and the two storage
 * names are not on it. So on Node 25+ `window.localStorage` stays Node's undefined instead of
 * jsdom's Storage, while on Node 22 and 24 (no such globals) it is jsdom's.
 *
 * In a jsdom test file (`// @vitest-environment jsdom`) this points both names at the jsdom
 * window's own Storage objects, the same ones Node 22 and 24 already get, and puts the originals
 * back when the file is done. Test files in the default node environment are left alone.
 */
import { afterAll } from 'vitest';

type StorageKey = 'localStorage' | 'sessionStorage';

const STORAGE_KEYS: StorageKey[] = ['localStorage', 'sessionStorage'];

// Vitest's jsdom environment exposes the JSDOM instance as `globalThis.jsdom`.
const dom = (globalThis as { jsdom?: { window: Pick<Window, StorageKey> } }).jsdom;

if (dom) {
  const originals = new Map<StorageKey, PropertyDescriptor | undefined>();

  for (const key of STORAGE_KEYS) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      enumerable: true,
      get: () => dom.window[key],
    });
  }

  afterAll(() => {
    for (const [key, descriptor] of originals) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        delete (globalThis as Partial<Record<StorageKey, unknown>>)[key];
      }
    }
  });
}
