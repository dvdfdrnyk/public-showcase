'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Z } from '@/components/ui/overlay-stack';

// Surfaces a non-blocking "new version available" prompt when a freshly-deployed
// service worker is detected (see src/app/sw.ts skipWaiting:false). One banner,
// two states (David, 2026-12-20):
//   1. Download: the bar fills through parsed and installing and reaches 100%
//      at installed — "Update ready", with Reload. The update is fully loaded
//      then, so the bar no longer stops short of 100%.
//   2. Activation (after Reload, or once the new worker activates on its
//      own): "Activating update…" with a full, pulsing bar and no percentage,
//      and the "Refresh if stuck" escape hatch in place of Reload.
// There is no auto-reload timeout, so a stuck activation never yanks the page
// out from under the user; they decide when to bail.
const STATE_LABEL: Record<ServiceWorkerState, string> = {
  parsed: 'Preparing…',
  installing: 'Downloading update…',
  installed: 'Update ready',
  activating: 'Activating update…',
  activated: 'Update activated',
  redundant: 'Update failed',
};

// The download state's gauge — an honest, STAGED mapping of the SW lifecycle
// up to "installed" (the new version fully downloaded and waiting). Serwist
// does not expose byte-level precache progress to the page without SW→client
// postMessage plumbing, so this maps the discrete lifecycle events (the signals
// we DO get, via `statechange`) to a monotonically increasing fill.
// `redundant` (install failed) fills the bar in the error color instead. The
// activation state has no percentage (see above).
const PROGRESS_PCT: Record<ServiceWorkerState, number> = {
  parsed: 10,
  installing: 40,
  installed: 100,
  activating: 100,
  activated: 100,
  redundant: 100,
};

export default function ServiceWorkerUpdater() {
  const [pending, setPending] = useState<ServiceWorker | null>(null);
  const [swState, setSwState] = useState<ServiceWorkerState>('parsed');
  const [clicked, setClicked] = useState(false);
  const reloadedRef = useRef(false);
  const pathname = usePathname();

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const sw = navigator.serviceWorker;

    // Dev hygiene: Serwist is disabled in development (next.config), so NO service
    // worker should be active here. But one registered during a prior
    // production/Docker run on the SAME origin (e.g. localhost:3000) lingers and
    // intercepts /_next/static, serving STALE cached chunks that silently mask
    // every source edit (this cost a long debug session on 2026-06-30). In dev,
    // proactively unregister any SW + drop its caches so the dev server's fresh
    // output always wins. Production behavior (the update-nudge below) is untouched.
    if (process.env.NODE_ENV === 'development') {
      void (async () => {
        const regs = await sw.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
        if (typeof caches !== 'undefined') {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
      })();
      return;
    }

    // Snapshot at mount: was an SW already controlling this page? Only a genuine
    // controller SWAP (a real update) warrants a reload/prompt. The first-ever
    // install claims an uncontrolled page via clientsClaim — the page is already
    // fresh, so reloading is pointless AND races with in-flight user navigations,
    // cancelling the first click (the "Sign in with GitHub" first-click no-op).
    // Every reload path below is gated on this mount-time snapshot.
    const hadController = !!sw.controller;

    // An update only matters when an SW is already in control — otherwise this
    // is the first-ever install (no stale assets, nothing to prompt about).
    const track = (target: ServiceWorker) => {
      if (!hadController) return;
      setPending(target);
      setSwState(target.state);
      target.addEventListener('statechange', () => {
        setSwState(target.state);
        if (target.state === 'activated' && !reloadedRef.current) {
          reloadedRef.current = true;
          window.location.reload();
        }
        // A `redundant` pending SW means the install FAILED. Keep the banner
        // mounted (do not null `pending`) so the progress gauge can surface the
        // error state ("Update failed") — the user gets a Refresh action + the
        // ✕ dismiss instead of the prompt silently vanishing.
      });
    };

    let reg: ServiceWorkerRegistration | null = null;

    sw.getRegistration().then((registration) => {
      if (!registration) return;
      reg = registration;
      if (registration.waiting) track(registration.waiting);
      registration.addEventListener('updatefound', () => {
        if (registration.installing) track(registration.installing);
      });
      registration.update().catch(() => {});
    });

    // Belt-and-suspenders: controllerchange fires when the new SW (via
    // clientsClaim) takes over. The per-SW statechange above is the primary
    // signal; this catches the case where state mirroring lags the controller
    // swap. reloadedRef guards against double-reload; !hadController skips the
    // first-ever install claim (no prior controller = nothing to refresh, and
    // reloading there would cancel the user's first navigation).
    const onControllerChange = () => {
      if (reloadedRef.current || !hadController) return;
      reloadedRef.current = true;
      window.location.reload();
    };
    sw.addEventListener('controllerchange', onControllerChange);

    const checkForUpdate = () => reg?.update().catch(() => {});
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkForUpdate();
    };
    document.addEventListener('visibilitychange', onVisible);
    const interval = setInterval(checkForUpdate, 60 * 60 * 1000);

    return () => {
      sw.removeEventListener('controllerchange', onControllerChange);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(interval);
    };
  }, []);

  // App Router client-side navigations do NOT fire `visibilitychange`, so a user
  // actively navigating a single tab would otherwise wait up to an hour (the
  // interval above) to detect a new build. Kick an SW update check on every
  // pathname change so the "new version" banner appears within ~1s of an in-app
  // nav. Runs its own getRegistration() lookup — `reg` above is scoped to the
  // mount effect — and is fully guarded for SSR / unsupported browsers.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    if (process.env.NODE_ENV === 'development') return;
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.update())
      .catch(() => {});
  }, [pathname]);

  if (!pending) return null;

  const manualRefresh = () => {
    if (reloadedRef.current) return;
    reloadedRef.current = true;
    window.location.reload();
  };

  // The user just clicked but the SW state hasn't transitioned yet — surface
  // the perceived state ("activating") instead of the stale 'installed'.
  const effectiveState: ServiceWorkerState =
    clicked && swState === 'installed' ? 'activating' : swState;

  const isError = effectiveState === 'redundant';
  const pct = PROGRESS_PCT[effectiveState];
  // The second state: Reload was clicked, or the new worker is activating on
  // its own (another tab accepted the update).
  const activating =
    !isError && (clicked || effectiveState === 'activating' || effectiveState === 'activated');

  const accept = () => {
    // On a failed update the primary action reloads the page (re-registers +
    // re-checks for the new SW) instead of the no-op SKIP_WAITING path.
    if (isError) {
      manualRefresh();
      return;
    }
    if (swState !== 'installed' || clicked) return;
    setClicked(true);
    pending.postMessage({ type: 'SKIP_WAITING' });
    // No auto-reload timeout — the statechange listener above triggers the
    // reload when the SW reaches 'activated'. If activation stalls, the banner's
    // second state offers a manual "Refresh if stuck".
  };

  const primaryTitle = isError
    ? 'Update failed.'
    : activating
      ? 'Updating to the new version…'
      : swState === 'installed'
        ? 'A new version is available.'
        : 'A new version is downloading.';

  const primaryLabel = isError ? 'Refresh' : swState === 'installed' ? 'Reload' : 'Preparing…';
  const primaryDisabled = isError ? false : swState !== 'installed';

  return (
    // With the toasts (Z.toast, components/ui/overlay-stack.ts): above every
    // overlay, unblurred (v2.0.10).
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2" style={{ zIndex: Z.toast }}>
      <div
        role="status"
        aria-live="polite"
        data-testid="sw-update-banner"
        data-phase={isError ? 'failed' : activating ? 'activating' : 'download'}
        className="flex flex-col gap-2 px-4 py-3 min-w-[340px] max-w-[calc(100vw-2rem)] bg-[#232323] border border-[#383838] text-sm text-[#EFECE7] shadow-2xl"
      >
        <div className="flex items-center gap-3">
          {/* On a phone the title wraps, so the button keeps its one line. */}
          <span className="flex-1 whitespace-nowrap max-sm:min-w-0 max-sm:whitespace-normal">{primaryTitle}</span>
          {activating ? (
            // The second state's action: the manual escape if activation stalls.
            <button
              onClick={manualRefresh}
              className="shrink-0 whitespace-nowrap btn-trim btn-pad-1 border border-[#383838] text-[#EFECE7] text-xs font-medium uppercase tracking-widest hover:bg-[#2E2E2E] transition-colors"
            >
              Refresh if stuck
            </button>
          ) : (
            <button
              onClick={accept}
              disabled={primaryDisabled}
              className="shrink-0 whitespace-nowrap btn-trim btn-pad-1 bg-[#EFECE7] text-[#121212] text-xs font-medium uppercase tracking-widest transition-opacity hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:opacity-40"
            >
              {primaryLabel}
            </button>
          )}
          <button
            onClick={() => setPending(null)}
            className="text-[#A39C8F] hover:text-[#EFECE7] transition-colors flex-shrink-0 leading-none"
            aria-label="Dismiss update notification"
          >
            ✕
          </button>
        </div>

        {/* The gauge. Mirrors WikilinkBuildBar's idiom: a rounded-full
            translucent-Ivory track with an Ivory fill animating its width over
            0.35s, an uppercase tracked Stone stage label and, while
            downloading, a right-aligned tabular-nums percentage. While
            activating the bar is full and pulses, with no percentage; on
            `redundant` it fills in the error color. */}
        <div>
          <div className="flex items-center justify-between gap-3 mb-1.5">
            <span
              className={`text-[10px]/[14px] font-medium uppercase tracking-[0.15em] ${
                isError ? 'text-[#E08B7E]' : 'text-[#A39C8F]'
              }`}
            >
              {STATE_LABEL[effectiveState]}
            </span>
            {activating ? null : (
              <span className="text-[11px]/[16px] font-medium tabular-nums text-[#EFECE7]">{pct}%</span>
            )}
          </div>
          <div
            role="progressbar"
            aria-valuenow={activating ? undefined : pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={isError ? 'Update failed' : 'Update progress'}
            className="h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE7]/15"
          >
            <div
              className={`h-full rounded-full ${
                isError ? 'bg-[#E08B7E]' : 'bg-[#EFECE7]/70'
              } ${activating ? 'animate-pulse motion-reduce:animate-none' : ''}`}
              style={{ width: activating ? '100%' : `${pct}%`, transition: 'width 0.35s ease' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
