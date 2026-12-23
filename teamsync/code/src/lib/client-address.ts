import { isIP } from 'net';

/**
 * Which client a request comes from, for the per-address limits
 * (lib/ip-rate-limit.ts), the upgrade guard and the log lines. Its own module,
 * with no database imports, so proxy.ts can use it too.
 */

/** How many proxies in front of the app to trust, from TRUST_PROXY: unset, "false" or "0" trust none; "true" trusts one; a number trusts that many. */
export function trustedProxyHops(setting: string | undefined = process.env.TRUST_PROXY): number {
  const value = (setting ?? '').trim().toLowerCase();
  if (!value || value === 'false' || value === '0' || value === 'no') return 0;
  if (value === 'true' || value === 'yes') return 1;
  const hops = Number(value);
  return Number.isInteger(hops) && hops > 0 && hops < 10 ? hops : 0;
}

/**
 * The client address a request is counted under. X-Forwarded-For is read only
 * when TRUST_PROXY says the app is behind that many proxies; then the entry the
 * nearest trusted proxy added is used, so a client can't choose its own
 * address by sending the header. Otherwise the socket address is used. An IPv6
 * address counts as its /64, the block one host typically controls.
 */
export function clientAddress(
  socketAddress: string | undefined,
  forwardedFor: string | string[] | undefined,
  hops: number = trustedProxyHops(),
): string {
  let candidate = socketAddress;
  if (hops > 0 && forwardedFor) {
    const entries = (Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor)
      .split(',')
      .map((e) => e.trim())
      .filter(Boolean);
    if (entries.length > 0) candidate = entries[Math.max(0, entries.length - hops)];
  }
  return normalizeAddress(candidate) ?? normalizeAddress(socketAddress) ?? 'unknown';
}

/** Strips ports, brackets and the IPv4-mapped prefix; reduces IPv6 to its /64. Null when not an address. */
export function normalizeAddress(raw: string | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value);
  if (bracketed) value = bracketed[1];
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(value)) value = value.slice(0, value.lastIndexOf(':'));
  if (value.toLowerCase().startsWith('::ffff:') && isIP(value.slice(7)) === 4) value = value.slice(7);
  const zone = value.indexOf('%');
  if (zone !== -1) value = value.slice(0, zone);
  const kind = isIP(value);
  if (kind === 4) return value;
  if (kind === 6) return `${expandIPv6(value).slice(0, 4).join(':')}::/64`;
  return null;
}

function expandIPv6(address: string): string[] {
  const [head, tail] = address.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail !== undefined && tail !== '' ? tail.split(':') : [];
  // An embedded IPv4 tail (::ffff:1.2.3.4 style) only affects the last 32 bits.
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.map((g) => (g.includes('.') ? '0' : g.replace(/^0+(?=.)/, '')));
}
