/**
 * Which address the server listens on.
 *
 * `server.listen(port)` with no host listens on every interface, which the
 * container needs for the real copy (the platform's load balancer reaches it
 * from outside). The demo copy is different: in the container it sits behind
 * the front door on a local port, and `pnpm demo` on a laptop should not be
 * reachable from the rest of the network. So:
 *
 * - LISTEN_HOST, when set, names the one address to listen on, in either copy;
 * - unset, the real copy listens on every interface;
 * - unset, the demo copy (DEMO_MODE=true) listens on 127.0.0.1 only.
 */

const LOOPBACK = '127.0.0.1';

function configured(env: NodeJS.ProcessEnv): string | undefined {
  const value = env.LISTEN_HOST?.trim();
  return value ? value : undefined;
}

/** The real copy's address: LISTEN_HOST, or undefined for every interface. */
export function listenHost(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return configured(env);
}

/** The demo copy's address: LISTEN_HOST, or 127.0.0.1. */
export function demoListenHost(env: NodeJS.ProcessEnv = process.env): string {
  return configured(env) ?? LOOPBACK;
}

/** The address this process listens on (undefined: every interface). */
export function serverListenHost(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.DEMO_MODE === 'true' ? demoListenHost(env) : listenHost(env);
}
