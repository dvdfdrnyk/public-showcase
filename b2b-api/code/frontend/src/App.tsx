import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { getSession, setSession, setOnUnauthorized } from './api/client';
import { SubscriberAuth } from './auth/SubscriberAuth';
import { KeysPage } from './pages/KeysPage';
import { CostPage } from './pages/CostPage';
import { ReportsPage } from './pages/ReportsPage';
import { TiersPage } from './pages/TiersPage';
import { Button } from './ui/primitives';
import { theme } from './ui/theme';
import Wordmark from './design-system/Wordmark';

/**
 * The dashboard shell. 23 STREET app surface — palette/type/components
 * from src/design-system (app.css + colors_and_type.css); tokens in ui/theme.ts.
 *
 * Routing (F-12): unique paths (/login, /keys, /usage, /reports, /tiers) via the
 * History API — no router dependency added. A lost/expired session (e.g. after a
 * backend restart) bounces to /login through the client's global 401 handler,
 * rather than stranding the user on a "not authenticated" shell.
 */
const LOGIN_PATH = '/login';
const DEFAULT_ROUTE = '/keys';
const ROUTES: { path: string; label: string; render: () => ReactNode }[] = [
  { path: '/keys', label: 'Keys & tier', render: () => <KeysPage /> },
  { path: '/usage', label: 'Usage & cost', render: () => <CostPage /> },
  { path: '/reports', label: 'Reports', render: () => <ReportsPage /> },
  { path: '/tiers', label: 'Tiers', render: () => <TiersPage /> },
];

export function App() {
  const [account, setAccount] = useState<string | null>(getSession());
  const [path, setPath] = useState<string>(window.location.pathname);

  const navigate = useCallback((to: string) => {
    if (window.location.pathname !== to) {
      window.history.pushState({}, '', to);
    }
    setPath(to);
  }, []);

  // Browser back/forward.
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Global 401 → drop the session and bounce to /login (F-12).
  useEffect(() => {
    setOnUnauthorized(() => {
      setAccount(null);
      navigate(LOGIN_PATH);
    });
    return () => setOnUnauthorized(null);
  }, [navigate]);

  // Keep the URL coherent with auth state (in an effect, never during render).
  useEffect(() => {
    if (!account && path !== LOGIN_PATH) {
      navigate(LOGIN_PATH);
    } else if (account && (path === LOGIN_PATH || !ROUTES.some((r) => r.path === path))) {
      navigate(DEFAULT_ROUTE);
    }
  }, [account, path, navigate]);

  if (!account) {
    return (
      <SubscriberAuth
        onSignedIn={(id) => {
          setAccount(id);
          navigate(DEFAULT_ROUTE);
        }}
      />
    );
  }

  const current = ROUTES.find((r) => r.path === path) ?? ROUTES[0];

  function signOut() {
    setSession(null);
    setAccount(null);
    navigate(LOGIN_PATH);
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        background: theme.color.bg,
        color: theme.color.text,
        fontFamily: theme.sans,
      }}
    >
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '16px 24px',
          borderBottom: `1px solid ${theme.color.hairline}`,
        }}
      >
        {/* Brand lockup: the 23 STREET wordmark (component-first, never typeset)
            + a hairline rule + the product surface label. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <Wordmark height={15} className="text-ivory" />
          <span style={{ width: 1, height: 18, background: theme.color.hairline }} />
          <span className="standard-label" style={{ color: theme.color.textMuted }}>
            Developer Dashboard
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <span
            style={{
              fontFamily: theme.mono,
              fontSize: 11,
              color: theme.color.textMuted,
              letterSpacing: '0.02em',
            }}
          >
            {account.slice(0, 8)}…
          </span>
          <Button variant="ghost" onClick={signOut}>
            Sign out
          </Button>
        </div>
      </header>

      <nav
        style={{
          display: 'flex',
          gap: 28,
          padding: '0 24px',
          borderBottom: `1px solid ${theme.color.border}`,
        }}
      >
        {ROUTES.map((r) => {
          const active = current.path === r.path;
          return (
            <button
              key={r.path}
              type="button"
              onClick={() => navigate(r.path)}
              style={{
                background: 'none',
                border: 0,
                cursor: 'pointer',
                padding: '14px 0',
                marginBottom: -1,
                fontFamily: theme.ui,
                fontSize: 12,
                textTransform: 'uppercase',
                letterSpacing: '0.18em',
                color: active ? theme.color.text : theme.color.textMuted,
                borderBottom: `1px solid ${active ? theme.color.text : 'transparent'}`,
                transition: 'color 200ms ease, border-color 200ms ease',
              }}
            >
              {r.label}
            </button>
          );
        })}
      </nav>

      <main style={{ maxWidth: 960, margin: '0 auto', padding: '32px 24px 64px' }}>
        {current.render()}
      </main>
    </div>
  );
}
