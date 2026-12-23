/**
 * Security headers the edge check (src/proxy.ts) puts on every page and API
 * response it handles.
 *
 * Pages get a Content Security Policy: scripts, styles, fonts and connections
 * from this origin only (Next.js needs inline scripts for hydration, and the
 * dev server needs eval and a socket), images from this origin or any https
 * host (GitHub avatars and markdown images), no plugins, no framing, and form
 * posts only to this origin or GitHub sign-in. API responses get a deny-all
 * policy, except /api/files/*, which sets its own sandboxed one.
 */

const DEV = () => process.env.NODE_ENV === 'development';

function pagePolicy(): string {
  const dev = DEV();
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
    "media-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://github.com",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function securityHeaders(pathname: string): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    // Browsers ignore HSTS on plain http (the local demo), so it is safe to send always.
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  };
  if (pathname.startsWith('/api/files/')) return headers;
  headers['Content-Security-Policy'] = pathname.startsWith('/api/')
    ? "default-src 'none'; frame-ancestors 'none'"
    : pagePolicy();
  return headers;
}
