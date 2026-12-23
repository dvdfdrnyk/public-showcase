/**
 * Phase 18 (PC-04) module host — the v2.1.2 ModuleHost dispatcher.
 *
 * Implements the transport-free `ModuleHost` contract from `protocol.ts` with
 * an IN-PROCESS transport that is SHAPED like a `MessageChannel` round-trip:
 * every `request()` builds a `ModuleMessage` envelope, validates it, then
 * dispatches to a registered handler. The future Web Worker host (v2.2.X)
 * re-implements ONLY this transport behind the SAME envelope + the SAME
 * `ModuleHost` interface — module code never changes (OD-2 / C-27).
 *
 * THE SECURITY SEAM (RESEARCH Pitfall 4 / threat T-18-01): the scope check runs
 * on EVERY envelope, BEFORE the handler is invoked. A module is handed only a
 * `ModuleHost` reference (no direct fetch/API handle), so there is no path that
 * skips this check. Grant-vs-deny is unit-tested in `host.test.ts`.
 */

import type { ModuleHost, ModuleMessage } from './protocol';
import type { ScopeString } from './scopes';

/**
 * Error thrown/rejected by the host, carrying a stable `.code` so callers and
 * tests can branch on `'scope_denied'` / `'unknown_action'` without string
 * matching the message.
 */
export class ModuleHostError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ModuleHostError';
    this.code = code;
  }
}

/** A handler resolves an action's payload to a result (sync or async). */
type ModuleHandler = (payload: unknown) => Promise<unknown> | unknown;

/** Generate a correlation id for an envelope (no external dependency). */
function nextEnvelopeId(): string {
  return `mh_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Create an in-process `ModuleHost`.
 *
 * @param args.grantedScopes - the scopes this install has been granted; any
 *   request for a scope outside this set rejects with `scope_denied` BEFORE
 *   the handler runs.
 * @param args.handlers - action-name → handler map. A request for an action
 *   with no handler rejects with `unknown_action` (after the scope check).
 */
export function createModuleHost(args: {
  grantedScopes: ScopeString[];
  handlers: Record<string, ModuleHandler>;
}): ModuleHost {
  const grants = new Set<ScopeString>(args.grantedScopes);

  return {
    async request<R = unknown>(action: string, scope: ScopeString, payload?: unknown): Promise<R> {
      // 1. Build the envelope — same shape a MessageChannel round-trip carries.
      //    The future Worker host posts this envelope across the port boundary;
      //    here we dispatch it in-process. The contract (ModuleMessage +
      //    ModuleHost) is identical across both transports.
      const envelope: ModuleMessage = {
        v: 1,
        id: nextEnvelopeId(),
        type: 'request',
        scope,
        action,
        payload,
      };

      // 2. SCOPE CHECK FIRST — the security seam (Pitfall 4 / T-18-01).
      //    Runs on every envelope, before any handler is invoked.
      if (!grants.has(envelope.scope)) {
        throw new ModuleHostError('scope_denied', envelope.scope);
      }

      // 3. Resolve the handler for the action.
      const handler = args.handlers[envelope.action];
      if (!handler) {
        throw new ModuleHostError('unknown_action', envelope.action);
      }

      // 4. Dispatch — await covers both sync and async handlers.
      const result = await handler(envelope.payload);
      return result as R;
    },
  };
}
