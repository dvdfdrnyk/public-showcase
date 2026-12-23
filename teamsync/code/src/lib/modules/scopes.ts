/**
 * Phase 18 (PC-04) module scope registry + classification helpers.
 *
 * The 6-scope vocabulary locked for v2.1.2 (18-CONTEXT OD-7 / C-30):
 *   - read.projects / read.repos / read.settings  — non-sensitive, auto-grant
 *     for first-party modules.
 *   - write.repos / ai.invoke / notifications.send — sensitive; require an
 *     explicit click-through consent regardless of first-party status.
 *
 * `ai.invoke` and `notifications.send` are RESERVED-UNCONSUMED in v2.1.2 — the
 * registry declares them so the consent UX + scope-check seam are complete on
 * day 1, but no v2.1.2 action maps to them yet.
 *
 * Pure data + helpers; no transport, no runtime imports. Consumed by the
 * permission-consent UX (18-04) and the ModuleHost scope-check seam (host.ts).
 */

/**
 * The canonical scope registry. Frozen so downstream code cannot mutate the
 * sensitivity classification at runtime (the scope-check seam relies on it).
 *
 * `as const` makes the keys a literal union via `ScopeString` below.
 */
export const SCOPE_REGISTRY = {
  'read.projects': { sensitive: false, label: 'Read your projects' },
  'read.repos': { sensitive: false, label: 'Read linked repo content' },
  'read.settings': { sensitive: false, label: 'Read your settings' },
  'write.repos': { sensitive: true, label: 'Write to linked repos' },
  'ai.invoke': { sensitive: true, label: 'Invoke AI on your behalf' },
  'notifications.send': { sensitive: true, label: 'Send you notifications' },
} as const;

/** The set of valid scope strings — the literal union of registry keys. */
export type ScopeString = keyof typeof SCOPE_REGISTRY;

/**
 * Is the given scope sensitive (requires explicit click-through consent)?
 * Sensitive scopes can NEVER be auto-granted, even for first-party modules.
 */
export function isSensitive(s: ScopeString): boolean {
  return SCOPE_REGISTRY[s].sensitive;
}

/**
 * May the given scope be auto-granted without an explicit consent click?
 *
 * Only true for non-sensitive scopes requested by a first-party module. Any
 * third-party module (firstParty=false) requires consent on ALL scopes; any
 * sensitive scope requires consent regardless of first-party status (C-30).
 */
export function autoGrantable(s: ScopeString, firstParty: boolean): boolean {
  return firstParty && !isSensitive(s);
}
