import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

/**
 * Local-only gate for the unauthenticated /dev/* routes (seeding, reset, the
 * live-sim controls).
 *
 * The routes carry no bearer token by design: the seed step, the CLI scripts
 * and the e2e fixtures call them. Their other gates are DEV_ENDPOINTS_ENABLED
 * (DevController.requireDev), DevModule not loading under NODE_ENV=production,
 * and the compose file publishing the API on 127.0.0.1 only. Those keep the
 * routes off the network, but not away from the developer's own browser:
 *
 *   - Any web page can send a "simple" cross-origin request to localhost, for
 *     example a body-less POST /dev/reset. CORS only hides the response; the
 *     request still runs. So a request that carries an Origin header must come
 *     from an allowed origin (DEMO_CORS_ORIGINS: the card app and the monitor).
 *     Requests with no Origin (curl, the seed container, scripts, tests) pass.
 *   - DNS rebinding points an attacker's hostname at 127.0.0.1, which makes a
 *     page same-origin with the API and lets its GETs carry no Origin. The
 *     Host header still names the attacker's hostname, so Host must be a
 *     local name: localhost, a loopback address, or the compose service name
 *     `api`, plus anything listed in DEV_ALLOWED_HOSTS.
 */
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]', 'api'];

function csv(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

/** Lower-cased hostname of a Host header value, without the port. */
function hostnameOf(host: string): string | null {
  try {
    return new URL(`http://${host}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

@Injectable()
export class DevRouteGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
    }>();

    const host = req.headers['host'];
    const allowedHosts = new Set(
      [...LOCAL_HOSTS, ...csv(process.env.DEV_ALLOWED_HOSTS)].map((h) => h.toLowerCase()),
    );
    const hostname = typeof host === 'string' ? hostnameOf(host) : null;
    if (!hostname || !allowedHosts.has(hostname)) {
      throw new ForbiddenException('dev endpoints answer only on a local host name');
    }

    const origin = req.headers['origin'];
    if (origin !== undefined) {
      const allowedOrigins = new Set(csv(process.env.DEMO_CORS_ORIGINS));
      if (typeof origin !== 'string' || !allowedOrigins.has(origin)) {
        throw new ForbiddenException('dev endpoints refuse cross-site browser requests');
      }
    }
    return true;
  }
}
