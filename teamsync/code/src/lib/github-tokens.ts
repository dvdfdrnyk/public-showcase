import type mongoose from 'mongoose';
import Account from '@/models/Account';

/**
 * The only code that loads an account's encrypted GitHub OAuth tokens.
 *
 * The two token fields are `select: false` on the Account schema, so an
 * ordinary account read (the signed-in user, the roster, any route) never
 * holds them. GitHub calls go through `withFreshToken` (lib/github-app.ts),
 * which asks this module for the tokens by account id, decrypts them only for
 * the call, and stores the rotated pair here after a refresh. Routes that just
 * need to know whether the caller has connected GitHub ask `hasGitHubToken`.
 *
 * Loaded tokens are cached per account object (a WeakMap, never a property on
 * the object, so they can't be serialized with it). A request resolves its
 * account once, so its GitHub calls share one read, and a refresh updates the
 * cache so later calls in the same request use the rotated token.
 */

export interface StoredGitHubTokens {
  /** Encrypted access token (lib/encryption.ts wire format), or null. */
  access_token_enc: string | null;
  /** Encrypted refresh token, or null. */
  refresh_token_enc: string | null;
}

type AccountRef = { _id?: unknown } | null | undefined;

const cache = new WeakMap<object, StoredGitHubTokens>();

function accountId(account: AccountRef): unknown {
  return account && typeof account === 'object' ? account._id : undefined;
}

/** Reads the encrypted token pair for an account, or null if it has none stored. */
export async function loadGitHubTokens(account: AccountRef): Promise<StoredGitHubTokens | null> {
  const id = accountId(account);
  if (!account || id === undefined || id === null) return null;
  const cached = cache.get(account);
  if (cached) return cached.access_token_enc ? cached : null;

  // Naming the two select:false fields in an inclusive projection is what
  // loads them; this returns just them and _id.
  const doc = await Account.findById(id)
    .select({ github_oauth_token_enc: 1, github_oauth_refresh_token_enc: 1 })
    .lean<{ github_oauth_token_enc?: string | null; github_oauth_refresh_token_enc?: string | null }>();

  const tokens: StoredGitHubTokens = {
    access_token_enc: doc?.github_oauth_token_enc || null,
    refresh_token_enc: doc?.github_oauth_refresh_token_enc || null,
  };
  cache.set(account, tokens);
  return tokens.access_token_enc ? tokens : null;
}

/** True when the account has a stored GitHub access token (it signed in with GitHub and hasn't signed out). */
export async function hasGitHubToken(account: AccountRef): Promise<boolean> {
  return (await loadGitHubTokens(account)) !== null;
}

/** Stores a rotated token pair (already encrypted) after a refresh. */
export async function storeGitHubTokens(
  account: AccountRef,
  tokens: { access_token_enc: string; refresh_token_enc: string },
): Promise<void> {
  const id = accountId(account);
  if (!account || id === undefined || id === null) return;
  await Account.updateOne(
    { _id: id as mongoose.Types.ObjectId },
    {
      $set: {
        github_oauth_token_enc: tokens.access_token_enc,
        github_oauth_refresh_token_enc: tokens.refresh_token_enc,
      },
    },
  );
  cache.set(account, { ...tokens });
}
