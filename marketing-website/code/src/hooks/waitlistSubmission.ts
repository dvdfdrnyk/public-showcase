// Waitlist-submission flag. Persisted to localStorage so the inline hero +
// closing CTA forms can render their success view directly on page load
// after a user has already submitted — no re-submission surface, no spam
// risk from the same browser.
//
// Storage decisions:
//   - localStorage, not sessionStorage: sessionStorage is scoped to a
//     single tab and dies on close, which defeats the intent — open a
//     new tab and the form is spammable again.
//   - JSON payload (not a bare "1"): leaves room to extend the record
//     without a storage-key migration. The only guaranteed fields are
//     `submitted` and `submittedAt`; consumers should tolerate missing
//     additions.
//   - No PII: the record only says "this browser has submitted at time
//     X." Email / name stay off the client so we don't leak identifiers
//     into a storage surface shared with any third-party script that
//     can read localStorage on this origin.
//   - No TTL: the flag is permanent until the user clears site data.
//     Expiring it would let spam back in; re-enabling submissions after
//     N days is a product decision, not a storage default.

const STORAGE_KEY = "23_waitlist_submitted";

interface StoredSubmission {
  submitted: boolean;
  submittedAt: number;
}

function readStored(): StoredSubmission | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSubmission>;
    if (parsed.submitted !== true || typeof parsed.submittedAt !== "number") {
      return null;
    }
    return { submitted: true, submittedAt: parsed.submittedAt };
  } catch {
    return null;
  }
}

/**
 * Writes the waitlist-submission flag. Idempotent — a second call
 * overwrites `submittedAt` with the newer timestamp but is otherwise a
 * no-op. Safe to call from any success path.
 */
export function markWaitlistSubmitted(): void {
  if (typeof window === "undefined") return;
  try {
    const entry: StoredSubmission = {
      submitted: true,
      submittedAt: Date.now(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // localStorage locked (e.g. Safari private browsing) — silently ignore.
    // The UI will still render success via in-memory state for this session.
  }
}

/**
 * Returns true when the current browser has a valid waitlist-submission
 * record in localStorage. Returns false for any malformed / missing /
 * unreadable state. Safe to call at any time including during SSR.
 */
export function hasWaitlistSubmitted(): boolean {
  if (typeof window === "undefined") return false;
  return readStored() !== null;
}

// To clear the flag during dev / testing, run in the browser console:
//   localStorage.removeItem("23_waitlist_submitted")
// Or use DevTools → Application → Local Storage → delete the row.
