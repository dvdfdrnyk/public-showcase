'use client';

/**
 * useAssignableUsers — team roster of members who can be assigned to a GitHub
 * Issue, sourced from the shared `GET /api/accounts` endpoint (token blobs are
 * stripped server-side; see lib/accounts.getAllAccounts).
 *
 * GitHub Issue assignees are keyed by **github login**, so only accounts with a
 * non-empty `github_login` are assignable — the value submitted for each
 * selected assignee is its `github_login`, while the UI shows the display
 * `name` (+ avatar). Mirrors ReplyComposer's on-mount fetch and its tolerance
 * for both response shapes (`{ accounts: [...] }` or a bare array).
 *
 * Graceful by design: a failed/empty fetch yields an empty `users` list (the
 * caller renders an empty dropdown / "no teammates" hint and still submits).
 */

import { useEffect, useState } from 'react';

export interface AssignableUser {
  _id: string;
  name: string;
  /** Non-empty github login — this is the value submitted as an assignee. */
  github_login: string;
  github_avatar_url: string | null;
  avatar_url: string | null;
  tag_color: string;
}

interface RawAccount {
  _id?: unknown;
  name?: unknown;
  github_login?: unknown;
  github_avatar_url?: unknown;
  avatar_url?: unknown;
  tag_color?: unknown;
}

export interface UseAssignableUsersResult {
  users: AssignableUser[];
  loading: boolean;
  error: string | null;
}

export function useAssignableUsers(): UseAssignableUsersResult {
  const [users, setUsers] = useState<AssignableUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/accounts')
      .then((r) => r.json())
      .then((data: unknown) => {
        // The endpoint returns { accounts: Account[] }, but tolerate a bare
        // array too (exactly like ReplyComposer).
        const arr: RawAccount[] = Array.isArray(data)
          ? (data as RawAccount[])
          : Array.isArray((data as { accounts?: unknown })?.accounts)
            ? ((data as { accounts: RawAccount[] }).accounts)
            : [];
        // Only offer accounts with a usable github_login — GitHub assignees are
        // github logins, so a member who never linked GitHub can't be assigned.
        const assignable: AssignableUser[] = arr
          .filter(
            (a): a is RawAccount & { github_login: string } =>
              typeof a.github_login === 'string' &&
              a.github_login.trim().length > 0,
          )
          .map((a) => ({
            _id: String(a._id ?? a.github_login),
            name:
              typeof a.name === 'string' && a.name.trim().length > 0
                ? a.name
                : a.github_login,
            github_login: a.github_login,
            github_avatar_url:
              typeof a.github_avatar_url === 'string' ? a.github_avatar_url : null,
            avatar_url: typeof a.avatar_url === 'string' ? a.avatar_url : null,
            tag_color: typeof a.tag_color === 'string' ? a.tag_color : '#A39C8F',
          }));
        if (!cancelled) {
          setUsers(assignable);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError('accounts_fetch_failed');
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { users, loading, error };
}
