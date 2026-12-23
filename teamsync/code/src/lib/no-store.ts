/**
 * Marks every response of a route handler `Cache-Control: no-store`, refusals
 * included. For per-person answers that must never be kept by a browser or a
 * shared cache and shown again (who is signed in, their notifications and
 * unread count, their digest): `private` alone still lets the browser reuse a
 * stored copy, for example after sign-out on a shared machine.
 */
export function noStore<A extends unknown[], R extends Response>(handler: (...args: A) => Promise<R>) {
  return async (...args: A): Promise<R> => {
    const res = await handler(...args);
    res.headers.set('Cache-Control', 'no-store');
    return res;
  };
}
