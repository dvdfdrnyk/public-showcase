import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Rate limits keyed by the authenticated cardholder, not the client IP.
 *
 * The stock ThrottlerGuard tracks by `req.ip`. Behind one address (the local
 * Docker stack, an office, a proxy) that made the four-hour refresh cooldown
 * shared: the first cardholder to refresh locked every other cardholder out.
 * The global BearerAuthGuard runs first and sets `req.userId`, so the limit
 * here is per principal; the IP is only a fallback for an unauthenticated
 * route, which none of the throttled routes are.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    if (typeof req.userId === 'string' && req.userId.length > 0) {
      return `user:${req.userId}`;
    }
    return `ip:${req.ip}`;
  }
}
