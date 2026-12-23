/**
 * The one check for a post-sign-in return path (`return_to` on /login, the
 * OAuth start and the OAuth callback).
 *
 * A return path must stay on this site. "Starts with / and not //" is not
 * enough: browsers read `/\evil.com` as `//evil.com`, and a tab or newline after
 * the first slash is dropped before the URL is parsed (`/\t/evil.com`). So the
 * value is refused if it holds a backslash or a control character, then parsed
 * against a throwaway origin and accepted only if it stays on that origin. What
 * comes back is the normalized path, query and hash, never a scheme or host.
 *
 * The normalized path is checked again: parsing resolves dot segments, so
 * `/.//evil.com`, `/x/..//evil.com` and `/%2e//evil.com` all come out as
 * `//evil.com`, which a browser reads as another host. Only what is returned
 * counts, so the leading-slash rules apply to the output, not just the input.
 * The output must also come back unchanged when parsed again, and its path,
 * decoded once more (as a proxy or a later hop might), must still pass the same
 * rules: `/%2F%2Fevil.com` or `/%5Cevil.com` is refused, not passed along.
 */

const FALLBACK = '/projects';
const MAX_LENGTH = 2048;
const BASE = 'http://return-path.invalid';
const UNSAFE_CHARS = /[\\\u0000-\u001f\u007f]/;

/** A path a browser would read as on this site: one leading slash, then not a slash or backslash. */
function isSitePath(path: string): boolean {
  return path.startsWith('/') && path[1] !== '/' && path[1] !== '\\';
}

export function safeReturnPath(raw: unknown, fallback: string = FALLBACK): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_LENGTH) return fallback;
  if (!isSitePath(raw)) return fallback;
  if (UNSAFE_CHARS.test(raw)) return fallback;
  let parsed: URL;
  try {
    parsed = new URL(raw, BASE);
  } catch {
    return fallback;
  }
  if (parsed.origin !== BASE) return fallback;
  const out = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  if (!isSitePath(out) || UNSAFE_CHARS.test(out)) return fallback;
  // What is returned must be stable: parsing it again gives the same value.
  let again: URL;
  try {
    again = new URL(out, BASE);
  } catch {
    return fallback;
  }
  if (again.origin !== BASE || `${again.pathname}${again.search}${again.hash}` !== out) return fallback;
  // And its path, decoded once more, must still be a plain on-site path.
  let decoded: string;
  try {
    decoded = decodeURIComponent(parsed.pathname);
  } catch {
    return fallback;
  }
  if (!isSitePath(decoded) || UNSAFE_CHARS.test(decoded)) return fallback;
  return out;
}
