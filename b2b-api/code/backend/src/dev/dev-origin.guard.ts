// dev-origin.guard.ts: the /dev routes answer browsers only on the dashboard's origin.
//
// The dev routes take no credentials by design (they exist only outside
// production, only when switched on, behind a port bound to 127.0.0.1). A port on
// 127.0.0.1 is still reachable from the user's own browser, though: any web page
// they have open can send a simple cross-site POST to http://localhost:8090/dev/reset,
// and a DNS-rebinding page can read GET /dev/roster's session tokens. Browsers
// send an Origin header on those requests, so a request whose Origin is not one of
// the dashboard's (B2B_CORS_ORIGINS) gets 403. Callers that aren't browsers (the
// seed step, the guided tour, curl, the tests) send no Origin and pass.

import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';

function allowedOrigins(): string[] {
  return (process.env.B2B_CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

@Injectable()
export class DevOriginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | string[] | undefined> }>();
    const raw = req.headers.origin;
    const origin = Array.isArray(raw) ? raw[0] : raw;
    if (!origin) return true;
    if (allowedOrigins().includes(origin)) return true;
    throw new ForbiddenException('dev routes accept browser calls only from the dashboard');
  }
}
