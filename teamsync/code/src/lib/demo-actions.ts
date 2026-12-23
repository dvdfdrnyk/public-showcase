import DemoAction, { type DemoActionOutcome } from '@/models/DemoAction';
import DemoCode from '@/models/DemoCode';

/**
 * The demo's action log (spec decision 7): for each save and each blocked
 * action, the code's internal id, the time, the action (method and route
 * pattern) and the outcome. No request bodies, no IP addresses, never the code.
 */

/**
 * The route pattern of a request: each path segment that is a route
 * parameter's value is replaced by `:name` (a catch-all's segments by
 * `:name*`), so `/api/projects/66ab…/updates` reads `/api/projects/:id/updates`.
 */
export function routePattern(pathname: string, params: Record<string, string | string[] | undefined>): string {
  const segments = pathname.split('/');
  const decoded = segments.map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
  for (const [name, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      for (let i = 0; i + value.length <= decoded.length; i++) {
        if (value.every((v, j) => decoded[i + j] === v)) {
          segments.splice(i, value.length, `:${name}*`);
          decoded.splice(i, value.length, `:${name}*`);
          break;
        }
      }
    } else if (typeof value === 'string' && value !== '') {
      const i = decoded.indexOf(value);
      if (i > 0) {
        segments[i] = `:${name}`;
        decoded[i] = `:${name}`;
      }
    }
  }
  return segments.join('/').slice(0, 250);
}

/**
 * Logs one action for code `codeId`. A save also counts toward the code's
 * save count. Never throws: the log must not break the request it records.
 */
export async function logDemoAction(entry: {
  codeId: string;
  method: string;
  pattern: string;
  outcome: DemoActionOutcome;
  at?: Date;
}): Promise<void> {
  try {
    await DemoAction.create({
      code_id: entry.codeId,
      at: entry.at ?? new Date(),
      action: `${entry.method.toUpperCase()} ${entry.pattern}`,
      outcome: entry.outcome,
    });
    if (entry.outcome === 'saved') await DemoCode.updateOne({ code_id: entry.codeId }, { $inc: { save_count: 1 } });
  } catch (err) {
    console.error('[demo-actions] could not log an action', (err as Error)?.name);
  }
}
