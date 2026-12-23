// Referrer / affiliate code capture + retrieval.
//
// Runtime flow:
//   1. On page load, `captureReferrerCode()` reads `?ref=…` from the URL.
//   2. If present AND valid (shape test below) AND nothing is already stored
//      (first-touch), writes it to localStorage with a timestamp.
//   3. `getReferrerCode()` reads the stored code on demand.
//
// In this archived copy the code never leaves the browser: the waitlist has
// no backend (see presets/waitlist/WaitlistContext.tsx).
//
// Storage decisions:
//   - localStorage, not sessionStorage: supports the realistic flow where
//     someone clicks a referral link today and signs up next week.
//   - 30-day TTL: long enough for word-of-mouth, short enough to avoid
//     misattributing stale visits.
//   - First-touch: the earliest captured code wins. Subsequent visits with
//     different `?ref=…` params do NOT overwrite.

const STORAGE_KEY = "23_referrer";
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

// Accepted code shape: lowercase letters, digits, "_" and "-", up to 32.
const CODE_RE = /^[a-z0-9_-]{1,32}$/;

interface StoredReferrer {
  code: string;
  setAt: number;
}

function readStored(): string | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredReferrer>;
    if (!parsed.code || typeof parsed.setAt !== "number") return null;
    if (Date.now() - parsed.setAt > TTL_MS) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed.code;
  } catch {
    return null;
  }
}

/**
 * Captures `?ref=…` from the current URL into localStorage. Call once on
 * app mount. No-op when no code is present, the code fails the shape test,
 * a code is already stored (first-touch), or localStorage is unavailable
 * (private browsing, SSR, etc.).
 */
export function captureReferrerCode(): void {
  if (typeof window === "undefined") return;
  try {
    const params = new URLSearchParams(window.location.search);
    const incoming = params.get("ref")?.trim().toLowerCase();
    if (!incoming || !CODE_RE.test(incoming)) return;
    if (readStored()) return; // first-touch
    const entry: StoredReferrer = { code: incoming, setAt: Date.now() };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // localStorage locked (e.g. Safari private browsing) — silently ignore.
  }
}

/**
 * Returns the currently stored referrer code, or null if none / expired /
 * unreadable. Safe to call at any time.
 */
export function getReferrerCode(): string | null {
  if (typeof window === "undefined") return null;
  return readStored();
}
