import { isDemoMode } from '@/lib/demo';
import { encryptToken } from '@/lib/encryption';
import { withFreshToken } from '@/lib/github-app';
import type { AccountDocument } from '@/models/Account';

/**
 * Two stand-ins for the repo readers' GitHub plumbing (spec R2-1). Outside the
 * demo copy they are exactly withFreshToken and encryptToken. The demo copy has
 * no GitHub token: there the reader runs with none, and the cache layer
 * (getOrFetchTree / getOrFetchBlob) answers from the demo's repo snapshots
 * (lib/demo-github.ts). Anything else a reader tries reaches a GitHub client,
 * which refuses in demo mode (assertNotDemo).
 */

export function withTokenOrDemo<T>(account: Pick<AccountDocument, '_id'>, op: (accessToken: string) => Promise<T>): Promise<T> {
  return isDemoMode() ? op('') : withFreshToken(account, op);
}

export function cacheToken(accessToken: string): string {
  return isDemoMode() ? '' : encryptToken(accessToken);
}
