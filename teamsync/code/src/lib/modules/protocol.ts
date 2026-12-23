/**
 * Phase 18 (PC-04) module postMessage protocol — the C-27 contract.
 *
 * This file is the TRANSPORT-FREE, RUNTIME-FREE contract that both the
 * v2.1.2 in-process host (`host.ts`) AND the future Web Worker host (v2.2.X)
 * implement. It contains ONLY types — no `MessageChannel`, no `Worker`, no
 * `@/lib/*` runtime import. Keeping it pure is what makes the "design for
 * sandbox day-1" lock real instead of theater (RESEARCH Pitfall 2):
 *
 *   - A module NEVER imports a team-sync runtime symbol directly. It holds a
 *     `ModuleHost` reference and calls `host.request(...)`.
 *   - Swapping the in-process transport for a real Worker re-implements only
 *     `host.ts` behind this SAME envelope — module code never changes.
 *
 * The only import here is the `ScopeString` *type* from `./scopes` (a
 * type-only dependency on the scope vocabulary, no runtime coupling).
 */

import type { ScopeString } from './scopes';

/**
 * The single message envelope exchanged between a module and the host.
 * Shaped like a `MessageChannel` round-trip so the Worker swap is a transport
 * change only (C-27).
 *
 * @typeParam P - the payload type for this message.
 */
export interface ModuleMessage<P = unknown> {
  /** Protocol version. Pinned to 1 for v2.1.2. */
  v: 1;
  /** Correlation id — pairs a `response` with its originating `request`. */
  id: string;
  /** Envelope direction. */
  type: 'request' | 'response' | 'event';
  /** The scope this action requires — checked against grants BEFORE dispatch. */
  scope: ScopeString;
  /** The action name, e.g. `'projects.list'`. */
  action: string;
  /** Action payload. */
  payload: P;
  /** Present on a `response` envelope when the request failed. */
  error?: { code: string; message: string };
}

/**
 * The ONLY way a module talks to team-sync. Both the in-process host and the
 * future Worker host implement this identical interface — there is no
 * transport coupling in the contract, and no second entry point.
 */
export interface ModuleHost {
  /**
   * Request an action from the host. Resolves with the handler result; rejects
   * with an error carrying a `.code` (e.g. `'scope_denied'`, `'unknown_action'`)
   * when the scope is not granted or no handler is registered.
   */
  request<R = unknown>(action: string, scope: ScopeString, payload?: unknown): Promise<R>;
}
