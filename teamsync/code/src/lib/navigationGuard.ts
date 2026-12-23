// Module-level navigation guard for dirty-state blocking.
// Persists across React component lifecycles — no race with unmounting.
// Usage:
//   Page with dirty state: registerNavGuard(fn) / registerNavGuard(null)
//   AppShell navigation: requestNavigation(href) → false means blocked

type GuardFn = (href: string) => void;

let _guard: GuardFn | null = null;

/** Register a guard. Pass null to clear. */
export function registerNavGuard(fn: GuardFn | null): void {
  _guard = fn;
}

/**
 * Request navigation to href.
 * Returns true if navigation should proceed, false if blocked.
 * When blocked, the guard fn handles showing the confirm dialog.
 */
export function requestNavigation(href: string): boolean {
  if (_guard) {
    _guard(href);
    return false;
  }
  return true;
}
