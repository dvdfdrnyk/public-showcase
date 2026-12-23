import type { NextFunction, Request, Response } from 'express';

/**
 * A per-client fixed-window request limiter (DoS guard for the whole HTTP surface).
 *
 * Every request from one client address counts against a window; over the limit the API answers
 * 429 with the same sanitized body shape as AllExceptionsFilter and a Retry-After header. The
 * liveness route is exempt so a container healthcheck never trips it. In-memory and per process,
 * which fits the single-process local stack (a shared store is the multi-instance answer).
 *
 * Defaults: 600 requests per minute per address. Env: SUS_RATE_LIMIT_MAX, SUS_RATE_LIMIT_WINDOW_MS.
 */

interface Window {
  count: number;
  resetAt: number;
}

const MAX_TRACKED_CLIENTS = 10_000;
const EXEMPT_PATHS = new Set(['/health']);

export interface RateLimitOptions {
  max: number;
  windowMs: number;
}

function envInt(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function rateLimitOptionsFromEnv(): RateLimitOptions {
  return {
    max: envInt('SUS_RATE_LIMIT_MAX', 600),
    windowMs: envInt('SUS_RATE_LIMIT_WINDOW_MS', 60_000),
  };
}

export function createRateLimitMiddleware(opts: RateLimitOptions) {
  const windows = new Map<string, Window>();

  return function rateLimit(req: Request, res: Response, next: NextFunction): void {
    if (EXEMPT_PATHS.has(req.path)) {
      next();
      return;
    }
    const key = req.ip ?? req.socket.remoteAddress ?? 'unknown';
    const now = Date.now();
    let w = windows.get(key);
    if (!w || w.resetAt <= now) {
      windows.delete(key);
      w = { count: 0, resetAt: now + opts.windowMs };
      windows.set(key, w);
      if (windows.size > MAX_TRACKED_CLIENTS) {
        for (const [k, v] of windows) {
          if (windows.size <= MAX_TRACKED_CLIENTS) break;
          if (v.resetAt <= now || k !== key) windows.delete(k);
        }
      }
    }
    w.count += 1;
    if (w.count > opts.max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((w.resetAt - now) / 1000))));
      res.status(429).json({
        error: 'rate_limited',
        code: 'rate_limited',
        message: 'Rate limit exceeded.',
      });
      return;
    }
    next();
  };
}
