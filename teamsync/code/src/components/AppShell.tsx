'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import NotificationDrawer from './NotificationDrawer';
import ModuleNavEntries from '@/components/modules/ModuleNavEntries';
import NotificationDot from '@/components/inbox/NotificationDot';
import { useInboxNotifications } from '@/hooks/useInboxNotifications';
import { requestNavigation } from '@/lib/navigationGuard';
import { clearSwRuntimeCaches } from '@/lib/sw-cache';
import { useIsDemo } from '@/components/demo/demo-client';
import Wordmark from '@/components/Wordmark';
import { usePresence } from '@/hooks/usePresence';
import { DURATION } from '@/lib/motion';
import { readableTextColor } from '@/lib/color';
import { onProfileUpdated } from '@/lib/profile-events';

/** The header avatar before the account's own color is known (row 2b). */
const AVATAR_PLACEHOLDER_FILL = '#2E2E2E';
const AVATAR_PLACEHOLDER_TEXT = '#EFECE7';
/** Row 2b: a change of the avatar's color fades over 150 ms, CSS ease-in-out (the tokens). */
const AVATAR_COLOR_TRANSITION = ['background-color', 'color', 'border-color']
  .map((property) => `${property} var(--motion-base) var(--motion-ease-css-in-out)`)
  .join(', ');

/** Session over: drop the service worker's cached pages first (they can hold
 * another member's data for up to 24 h), then go to sign-in, as manual
 * sign-out already does. */
function goToLogin(): void {
  void clearSwRuntimeCaches().finally(() => {
    window.location.href = '/login';
  });
}

const NOTIFICATION_BADGE_MAX = 99;

// INBOX-06 (Phase 17, D-PP-04): GitHub-notification reasons that surface the
// header dot. Distinct from the v1 in-app bell count — see below.
const GITHUB_DOT_REASONS = new Set(['mention', 'assign', 'review_requested']);

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function AppShell({
  children,
  demoMode = false,
}: {
  children: React.ReactNode;
  /** DEMO_MODE=true: no live-update stream and no GitHub notification polling. */
  demoMode?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  // Read at request time on the client too: pages prerendered at build time
  // were rendered without demo mode (components/demo/demo-client.ts).
  const demo = useIsDemo(demoMode);

  const [drawerOpen, setDrawerOpen] = useState(false);
  // Latch: flips true on the drawer's first open and never resets. Gates the
  // NotificationDrawer's list/count fetches so the always-mounted drawer no
  // longer fetches while closed — the count below (AppShell's own 30s poll)
  // owns the badge until then.
  const [drawerLoaded, setDrawerLoaded] = useState(false);
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  // Row 2a: the user menu fades in and out over 100 ms, so it stays mounted
  // while its exit plays.
  const userMenu = usePresence(profileDropdownOpen, DURATION.quick);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [accountName, setAccountName] = useState<string>('');
  // Row 2b: the header avatar takes the account's tag color (and its picture,
  // when it has one), as components/Avatar.tsx draws a member.
  const [accountColor, setAccountColor] = useState<string | null>(null);
  const [accountAvatar, setAccountAvatar] = useState<string | null>(null);
  // The first color shows at once (the header fades in with the page); a
  // later change fades. Tracked while rendering, so the fade is on in the same
  // render that changes the color.
  const [drawnColor, setDrawnColor] = useState<string | null>(null);
  const [avatarFade, setAvatarFade] = useState(false);
  if (accountColor !== drawnColor) {
    setDrawnColor(accountColor);
    if (drawnColor !== null && accountColor !== null && !avatarFade) setAvatarFade(true);
  }
  const [unreadCount, setUnreadCount] = useState(0);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstallBanner, setShowInstallBanner] = useState(false);
  // Below 768px (md) the nav's links, bell and profile items move into a
  // dropdown under the bar, opened by a menu button (David, 2026-12-20).
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const isAuthPage = ['/login', '/register', '/pending'].includes(pathname ?? '');

  // F5: the notification bell is ALWAYS present in the nav — it opens the quick-
  // view drawer everywhere, and takes the active/bright state on /inbox (like the
  // other nav links). The dedicated "Inbox" text link was removed in favor of
  // this single entry point (the drawer's "View Inbox" + the profile menu still
  // reach the full page).
  const isInboxPage = pathname === '/inbox';

  // INBOX-06 (Phase 17) — GitHub-notification polling, ADDITIVE to the v1 bell
  // above (LM5). D-PP-03: poll page-view-only — gate `enabled` on the active
  // surface being the cross-project Inbox (/inbox) OR a project detail route
  // (which hosts the in-page Inbox tab). The hook itself layers the
  // visibilityState==='visible' requirement and tears the timer down when the
  // tab is backgrounded, so we only need the surface predicate here.
  const isInboxSurface =
    !isAuthPage &&
    (pathname === '/inbox' || (pathname?.startsWith('/projects/') ?? false));
  const { items: githubNotifItems } = useInboxNotifications({
    // Demo mode: the demo account has no GitHub identity, so there is nothing to poll.
    enabled: isInboxSurface && !demo,
  });
  // The header dot reflects UNDISMISSED GitHub mention/assign/review_requested
  // (D-PP-04) — functionally separate from `unreadCount` (the v1 in-app bell).
  const githubDotCount = githubNotifItems.filter(
    (i) =>
      i.unread === true &&
      typeof i.reason === 'string' &&
      GITHUB_DOT_REASONS.has(i.reason),
  ).length;

  // The header's view of the account: its name, tag color and picture.
  const applyAccount = useCallback((user: { name?: unknown; tag_color?: unknown; avatar_url?: unknown }) => {
    if (typeof user.name === 'string') setAccountName(user.name);
    if (typeof user.tag_color === 'string' && user.tag_color) setAccountColor(user.tag_color);
    if (user.avatar_url !== undefined) setAccountAvatar(typeof user.avatar_url === 'string' && user.avatar_url ? user.avatar_url : null);
  }, []);

  // Fetch current account info once on mount (skip on auth pages)
  useEffect(() => {
    if (isAuthPage) return;
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((data) => {
        if (data.user?._id) {
          setAccountId(data.user._id);
          setAccountName(data.user.name ?? '');
          applyAccount(data.user);
        }
      })
      .catch(() => {});
  }, [isAuthPage, applyAccount]);

  // Row 2b: a profile saved in Settings reaches the header at once, with no
  // reload (lib/profile-events.ts).
  useEffect(() => onProfileUpdated(applyAccount), [applyAccount]);

  // Re-verify auth when page is restored from bfcache (browser back/forward)
  useEffect(() => {
    if (isAuthPage) return;
    const handlePageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      // Hide immediately so the stale cached page never shows while we verify
      document.body.style.visibility = 'hidden';
      fetch('/api/auth/me').then((r) => {
        if (r.status === 401) {
          window.location.replace('/login?error=suspended');
        } else {
          document.body.style.visibility = '';
        }
      }).catch(() => { document.body.style.visibility = ''; });
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, [isAuthPage, router]);

  // SSE: server pushes invalidation immediately on suspension/denial.
  // Off in demo mode: the stream assumes one long-running server process, and
  // the focus/visibility re-check below still catches a revoked session.
  useEffect(() => {
    if (isAuthPage || demo) return;
    const es = new EventSource('/api/auth/events');
    // The server closed this stream because the account has more tabs open
    // than it keeps streams for (lib/sse.ts): stop here instead of
    // reconnecting, which would close another tab's stream in turn.
    es.addEventListener('evicted', () => es.close());
    es.addEventListener('invalidate', () => {
      fetch('/api/auth/logout', { method: 'POST' })
        .catch(() => {})
        // Same cache hygiene as the manual logout: the SW runtime caches hold
        // this (now-suspended) user's rendered pages/RSC payloads.
        .finally(() => {
          void clearSwRuntimeCaches().finally(() => {
            window.location.href = '/login?error=suspended';
          });
        });
    });
    return () => es.close();
  }, [isAuthPage, demo]);

  // Fallback: re-verify auth on focus/visibility change (covers SSE reconnect gap)
  useEffect(() => {
    if (isAuthPage) return;

    const checkAuth = () => {
      fetch('/api/auth/me')
        .then(async (r) => {
          if (r.status === 401) { goToLogin(); return; }
          if (!r.ok) return; // server error (5xx, crash) — stay logged in
          const data = await r.json();
          if (!data?.user?._id) { goToLogin(); return; }
          // A profile saved in another tab shows when this one comes back (row 2b).
          applyAccount(data.user);
        })
        .catch(() => {});
    };

    const handleVisibility = () => { if (document.visibilityState === 'visible') checkAuth(); };
    const handleFocus = () => checkAuth();

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [isAuthPage, applyAccount]);

  // Poll unread count every 30s when we have an accountId. Hidden-tab ticks
  // are skipped (each one is a full authenticated request server-side); a
  // visibilitychange listener catches the count up as soon as the tab returns.
  useEffect(() => {
    if (isAuthPage || !accountId) return;
    const fetchCount = () => {
      if (document.visibilityState === 'hidden') return;
      fetch(`/api/accounts/${accountId}/notifications/count`)
        .then((r) => {
          if (r.status === 401) { goToLogin(); return; }
          if (!r.ok) return; // server error (5xx, crash) — stay logged in
          return r.json();
        })
        .then((data) => data && setUnreadCount(data.count ?? 0))
        .catch(() => {});
    };
    fetchCount();
    const interval = setInterval(fetchCount, 30000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchCount();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [accountId]);

  // The user menu (row 2a) closes on a click outside it, and on Escape, which
  // gives focus back to the avatar. It isn't an overlay: no backdrop, no
  // blur and no scroll lock.
  useEffect(() => {
    if (!profileDropdownOpen) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-profile-dropdown]')) {
        setProfileDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setProfileDropdownOpen(false);
      profileButtonRef.current?.focus();
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('keydown', onKey);
    };
  }, [profileDropdownOpen]);

  // The phone menu closes on a route change (reset while rendering the new
  // path, React's pattern for state that follows a prop), on Escape (focus goes
  // back to its button) and on a tap outside the bar and the menu.
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setMenuOpen(false);
  }
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    const onPointer = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-app-nav]') && !target.closest('[data-app-menu]')) setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [menuOpen]);

  // Listen for PWA install prompt — skipped if user already dismissed
  useEffect(() => {
    const dismissed = localStorage.getItem('pwa-install-dismissed');
    if (dismissed) return;

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setShowInstallBanner(true);
    };

    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted' || outcome === 'dismissed') {
      setShowInstallBanner(false);
      localStorage.setItem('pwa-install-dismissed', 'true');
      setDeferredPrompt(null);
    }
  };

  const logOut = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    // Drop SW runtime caches (they hold this user's rendered
    // pages/RSC payloads) before handing the browser over.
    await clearSwRuntimeCaches();
    window.location.href = '/login';
  };

  if (isAuthPage) return <>{children}</>;

  const initials = accountName
    ? accountName
        .trim()
        .split(/\s+/)
        .map((w) => w[0]?.toUpperCase() ?? '')
        .slice(0, 2)
        .join('')
    : '?';

  // The phone menu's entries, in the bar's order: the four pages, then the
  // enabled modules, then the bell's and the profile menu's items.
  const menuPages: Array<{ href: string; label: string; active: boolean; prefetch?: false }> = [
    { href: '/projects', label: 'Projects', active: pathname?.startsWith('/projects') ?? false },
    { href: '/team', label: 'Team', active: pathname === '/team' },
    { href: '/digest', label: 'Digest', active: pathname === '/digest', prefetch: false },
    { href: '/memory', label: 'Memory', active: pathname === '/memory', prefetch: false },
  ];
  const menuItemClass = (active: boolean) =>
    `flex items-center gap-2 w-full py-3 text-left text-xs font-medium uppercase tracking-widest transition-colors ${
      active ? 'text-[#EFECE7]' : 'text-[#A39C8F] hover:text-[#EFECE7]'
    }`;
  const menuGo = (href: string) => {
    if (!requestNavigation(href)) return;
    setMenuOpen(false);
    router.push(href);
  };

  return (
    <>
      <nav
        data-app-nav=""
        className="fixed top-0 left-0 right-0 z-50 bg-[#121212] border-b border-[#383838] h-12 flex items-center px-4"
      >
        <div className="flex items-center justify-between w-full max-w-7xl mx-auto">
          <Link
            href="/projects"
            onClick={(e) => { if (!requestNavigation('/projects')) e.preventDefault(); }}
            className="font-[family-name:var(--font-display)] text-[#EFECE7] text-sm tracking-widest uppercase whitespace-nowrap hover:opacity-80 transition-opacity"
          >
            <Wordmark demo={demo} />
          </Link>

          {/* Phones (below md): a menu button in place of the links, bell and
              avatar. It animates to an X while open; a dot shows while there
              are unread notifications, whose count is in the menu. */}
          <button
            ref={menuButtonRef}
            type="button"
            data-testid="app-menu-button"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="app-menu"
            onClick={() => setMenuOpen((open) => !open)}
            className="md:hidden relative -mr-1 flex flex-col justify-center items-center w-9 h-9 gap-1.5 text-[#EFECE7]"
          >
            <span
              aria-hidden="true"
              className={`block w-5 h-px bg-current origin-center transition-transform duration-(--motion-slow) ease-(--motion-ease-out) ${menuOpen ? 'translate-y-[7px] rotate-45' : ''}`}
            />
            <span
              aria-hidden="true"
              className={`block w-5 h-px bg-current transition-all duration-(--motion-slow) ease-(--motion-ease-out) ${menuOpen ? 'opacity-0 scale-x-0' : 'opacity-100 scale-x-100'}`}
            />
            <span
              aria-hidden="true"
              className={`block w-5 h-px bg-current origin-center transition-transform duration-(--motion-slow) ease-(--motion-ease-out) ${menuOpen ? '-translate-y-[7px] -rotate-45' : ''}`}
            />
            {!menuOpen && (unreadCount > 0 || githubDotCount > 0) ? (
              <span
                aria-hidden="true"
                data-testid="app-menu-unread-dot"
                className="absolute top-1 right-0.5 w-2 h-2 rounded-full bg-[#EFECE7]"
              />
            ) : null}
          </button>

          <div className="hidden md:flex items-center gap-6">
            <Link
              href="/projects"
              onClick={(e) => { if (!requestNavigation('/projects')) e.preventDefault(); }}
              className={`text-xs font-medium uppercase tracking-widest transition-colors ${
                pathname === '/projects' || pathname?.startsWith('/projects')
                  ? 'text-[#EFECE7]'
                  : 'text-[#A39C8F] hover:text-[#EFECE7]'
              }`}
            >
              Projects
            </Link>
            <Link
              href="/team"
              onClick={(e) => { if (!requestNavigation('/team')) e.preventDefault(); }}
              className={`text-xs font-medium uppercase tracking-widest transition-colors ${
                pathname === '/team'
                  ? 'text-[#EFECE7]'
                  : 'text-[#A39C8F] hover:text-[#EFECE7]'
              }`}
            >
              Team
            </Link>
            <Link
              href="/digest"
              // Cold path: this link sits in the always-visible nav, so default
              // viewport prefetching re-fetched it on every page (measured 5×
              // per load, 2026-07-02). Digest is visited rarely; fetch on click.
              prefetch={false}
              onClick={(e) => { if (!requestNavigation('/digest')) e.preventDefault(); }}
              className={`text-xs font-medium uppercase tracking-widest transition-colors ${
                pathname === '/digest'
                  ? 'text-[#EFECE7]'
                  : 'text-[#A39C8F] hover:text-[#EFECE7]'
              }`}
            >
              Digest
            </Link>
            <Link
              href="/memory"
              // Cold path (library browser, visited rarely) — fetch on click
              // rather than viewport-prefetching it from every page.
              prefetch={false}
              onClick={(e) => { if (!requestNavigation('/memory')) e.preventDefault(); }}
              className={`text-xs font-medium uppercase tracking-widest transition-colors ${
                pathname === '/memory'
                  ? 'text-[#EFECE7]'
                  : 'text-[#A39C8F] hover:text-[#EFECE7]'
              }`}
            >
              Memory
            </Link>

            {/* PHASE 18 (PC-04, LM5): enabled-module nav entries — AUGMENTS the
                four links above; self-contained (own fetch + own pathname). */}
            <ModuleNavEntries />

            {/* PWA install link — only shown when browser fires beforeinstallprompt and user has not dismissed */}
            {showInstallBanner && (
              <button
                onClick={handleInstall}
                className="text-xs uppercase tracking-widest text-[#A39C8F] hover:text-[#EFECE7] transition-colors"
              >
                Install app
              </button>
            )}

            {/* INBOX-06 (Phase 17, D-PP-04): GitHub-notification header dot.
                ADDITIVE to the v1 bell (LM5) — a separate at-a-glance indicator
                for undismissed mention/assign/review_requested. NotificationDot
                returns null at zero. */}
            <NotificationDot count={githubDotCount} />

            {/* Bell icon + badge — ALWAYS present (F5). Opens the quick-view
                drawer on click everywhere; takes the bright active state on
                /inbox and partially highlights on hover, matching the other nav
                links. The SVG inherits its color from the button's text color. */}
            <button
              aria-label="Open notifications"
              onClick={() => { setDrawerOpen(true); setDrawerLoaded(true); }}
              className={`relative w-8 h-8 flex items-center justify-center transition-colors ${
                isInboxPage
                  ? 'text-[#EFECE7]'
                  : 'text-[#A39C8F] hover:text-[#EFECE7]'
              }`}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {unreadCount > 0 ? (
                <span
                  className="absolute -top-1 -right-1 font-semibold flex items-center justify-center"
                  style={{
                    minWidth: '18px',
                    height: '18px',
                    borderRadius: '9999px',
                    backgroundColor: '#EFECE7',
                    color: '#121212',
                    padding: '0 4px',
                    fontSize: '10px',
                    lineHeight: 1,
                  }}
                >
                  {unreadCount > NOTIFICATION_BADGE_MAX
                    ? `${NOTIFICATION_BADGE_MAX}+`
                    : unreadCount}
                </span>
              ) : null}
            </button>

            {/* Profile avatar dropdown — always visible */}
            <div className="relative" data-profile-dropdown="">
              {/* Row 2b: the account's own avatar, by components/Avatar.tsx's
                  rule: its picture in a ring of its tag color, or else its
                  tag color with initials in dark or light text, whichever
                  contrasts more. The header keeps its own initials rule. */}
              <button
                ref={profileButtonRef}
                data-testid="header-avatar"
                aria-label="Open profile menu"
                aria-expanded={profileDropdownOpen}
                onClick={() => setProfileDropdownOpen((v) => !v)}
                className="w-8 h-8 flex items-center justify-center rounded-full overflow-hidden"
                style={
                  accountAvatar
                    ? { transition: avatarFade ? AVATAR_COLOR_TRANSITION : undefined }
                    : {
                        backgroundColor: accountColor ?? AVATAR_PLACEHOLDER_FILL,
                        color: accountColor ? readableTextColor(accountColor) : AVATAR_PLACEHOLDER_TEXT,
                        fontSize: '11px',
                        lineHeight: '16px',
                        transition: avatarFade ? AVATAR_COLOR_TRANSITION : undefined,
                      }
                }
              >
                {accountAvatar ? (
                  // The button's label names it; the picture adds nothing to read.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={accountAvatar}
                    alt=""
                    width={32}
                    height={32}
                    className="w-8 h-8 rounded-full object-cover"
                    style={{
                      border: accountColor ? `2px solid ${accountColor}` : undefined,
                      transition: avatarFade ? AVATAR_COLOR_TRANSITION : undefined,
                    }}
                  />
                ) : (
                  initials
                )}
              </button>
              {userMenu.mounted ? (
                <div
                  data-testid="user-menu"
                  data-state={userMenu.status}
                  // Row 2a: a fade only, 100 ms on the snappy curve (the tokens).
                  // Not clickable while it fades out.
                  inert={!profileDropdownOpen}
                  className={`absolute right-0 top-full mt-1 z-50 py-1 min-w-[140px] transition-opacity duration-(--motion-quick) ease-(--motion-ease-snappy) ${
                    userMenu.shown ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  }`}
                  style={{ backgroundColor: '#232323', border: '1px solid #2E2E2E' }}
                >
                  <button
                    onClick={() => {
                      setProfileDropdownOpen(false);
                      if (requestNavigation('/inbox')) router.push('/inbox');
                    }}
                    className="w-full text-left px-4 py-2 text-sm hover:bg-[#2E2E2E] transition-colors"
                    style={{ color: '#EFECE7' }}
                  >
                    Inbox
                  </button>
                  <button
                    onClick={() => {
                      setProfileDropdownOpen(false);
                      if (requestNavigation('/digest')) router.push('/digest');
                    }}
                    className="w-full text-left px-4 py-2 text-sm hover:bg-[#2E2E2E] transition-colors"
                    style={{ color: '#EFECE7' }}
                  >
                    Digest
                  </button>
                  <button
                    onClick={() => {
                      setProfileDropdownOpen(false);
                      if (requestNavigation('/settings')) router.push('/settings');
                    }}
                    className="w-full text-left px-4 py-2 text-sm hover:bg-[#2E2E2E] transition-colors"
                    style={{ color: '#EFECE7' }}
                  >
                    Settings
                  </button>
                  <button
                    onClick={async () => {
                      setProfileDropdownOpen(false);
                      await logOut();
                    }}
                    className="w-full text-left px-4 py-2 text-sm hover:bg-[#2E2E2E] transition-colors"
                    style={{ color: '#EF4444' }}
                  >
                    Log out
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </nav>

      {/* The phone menu: full width under the bar, the entries stacked, the
          current page in ivory. Inert while closed, so its links are out of
          the tab order until it opens. */}
      <div
        id="app-menu"
        data-app-menu=""
        data-testid="app-menu"
        inert={!menuOpen}
        className={`md:hidden fixed top-12 left-0 right-0 z-50 overflow-hidden bg-[#121212] border-b border-[#383838] transition-[max-height,opacity] duration-(--motion-slow) ease-(--motion-ease-out) ${
          menuOpen ? 'max-h-[calc(100dvh-3rem)] opacity-100' : 'max-h-0 opacity-0 border-transparent'
        }`}
      >
        <div className="max-h-[calc(100dvh-3rem)] overflow-y-auto px-4 py-2">
          <ul className="flex flex-col">
            {menuPages.map((page) => (
              <li key={page.href}>
                <Link
                  href={page.href}
                  prefetch={page.prefetch}
                  aria-current={page.active ? 'page' : undefined}
                  onClick={(e) => {
                    if (!requestNavigation(page.href)) {
                      e.preventDefault();
                      return;
                    }
                    setMenuOpen(false);
                  }}
                  className={menuItemClass(page.active)}
                >
                  {page.label}
                </Link>
              </li>
            ))}
            <ModuleNavEntries variant="menu" onNavigate={() => setMenuOpen(false)} itemClassName={menuItemClass} />
            {showInstallBanner && (
              <li>
                <button type="button" onClick={() => { setMenuOpen(false); void handleInstall(); }} className={menuItemClass(false)}>
                  Install app
                </button>
              </li>
            )}
          </ul>
          <ul className="flex flex-col border-t border-[#2E2E2E] mt-2 pt-2">
            <li>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setDrawerOpen(true);
                  setDrawerLoaded(true);
                }}
                className={menuItemClass(false)}
              >
                Notifications
                {unreadCount > 0 ? (
                  <span
                    className="font-semibold flex items-center justify-center"
                    style={{
                      minWidth: '18px',
                      height: '18px',
                      borderRadius: '9999px',
                      backgroundColor: '#EFECE7',
                      color: '#121212',
                      padding: '0 4px',
                      fontSize: '10px',
                      lineHeight: 1,
                      letterSpacing: 0,
                    }}
                  >
                    {unreadCount > NOTIFICATION_BADGE_MAX ? `${NOTIFICATION_BADGE_MAX}+` : unreadCount}
                  </span>
                ) : null}
              </button>
            </li>
            <li>
              <button
                type="button"
                aria-current={isInboxPage ? 'page' : undefined}
                onClick={() => menuGo('/inbox')}
                className={menuItemClass(isInboxPage)}
              >
                Inbox
                <NotificationDot count={githubDotCount} />
              </button>
            </li>
            <li>
              <button
                type="button"
                aria-current={pathname === '/settings' ? 'page' : undefined}
                onClick={() => menuGo('/settings')}
                className={menuItemClass(pathname === '/settings')}
              >
                Settings
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={async () => {
                  setMenuOpen(false);
                  await logOut();
                }}
                className="flex items-center w-full py-3 text-left text-xs font-medium uppercase tracking-widest transition-colors text-[#EF4444] hover:text-red-300"
              >
                Log out
              </button>
            </li>
          </ul>
        </div>
      </div>

      <div className="pt-12">{children}</div>

      {/* Notification drawer — mounted whenever we have an accountId (the bell is
          always present now, incl. on /inbox where it opens the quick-view). */}
      {accountId ? (
        <NotificationDrawer
          accountId={accountId}
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          onCountChange={setUnreadCount}
          autoLoad={drawerLoaded}
        />
      ) : null}
    </>
  );
}
