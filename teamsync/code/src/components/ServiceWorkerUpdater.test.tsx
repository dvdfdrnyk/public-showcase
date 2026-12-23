// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, screen, waitFor, act } from '@testing-library/react';
import ServiceWorkerUpdater from './ServiceWorkerUpdater';
import { Z } from '@/components/ui/overlay-stack';

/**
 * Regression: the "Sign in with GitHub" first-click no-op.
 *
 * With clientsClaim:true (sw.ts), a first-ever install claims the open,
 * uncontrolled page and fires `controllerchange`. The updater used to
 * `window.location.reload()` on ANY controllerchange — so on a fresh visit the
 * page self-reloaded ~1–3s after paint, cancelling the user's first navigation
 * (the login click). The fix gates every reload path on a mount-time snapshot
 * of whether a controller already existed: reload only on a genuine SWAP
 * (a real update), never on the first-ever install claim.
 */

type Handlers = { controllerchange?: () => void };

function installSwMock(opts: { hasController: boolean }): Handlers {
  const handlers: Handlers = {};
  const swMock = {
    controller: opts.hasController ? ({} as ServiceWorker) : null,
    addEventListener: (type: string, cb: EventListenerOrEventListenerObject) => {
      if (type === 'controllerchange') handlers.controllerchange = cb as () => void;
    },
    removeEventListener: () => {},
    // Resolve to no registration — keeps the effect on the controllerchange path
    // without needing to model waiting/installing/update().
    getRegistration: () => Promise.resolve(undefined),
    getRegistrations: () => Promise.resolve([]),
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: swMock,
  });
  return handlers;
}

describe('ServiceWorkerUpdater — first-install reload guard', () => {
  let reloadMock: ReturnType<typeof vi.fn>;
  let originalLocation: Location;

  beforeEach(() => {
    reloadMock = vi.fn();
    originalLocation = window.location;
    // location.reload is read-only in jsdom — redefine the whole location object.
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, reload: reloadMock },
    });
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
     
    delete (navigator as any).serviceWorker;
    vi.restoreAllMocks();
  });

  it('does NOT reload on controllerchange for a first-ever install (no prior controller)', async () => {
    const handlers = installSwMock({ hasController: false });
    render(<ServiceWorkerUpdater />);
    await Promise.resolve(); // flush the getRegistration() microtask

    expect(handlers.controllerchange).toBeDefined();
    handlers.controllerchange!(); // simulate the clientsClaim controllerchange

    expect(reloadMock).not.toHaveBeenCalled();
  });

  it('DOES reload on controllerchange when replacing an existing controller (real update)', async () => {
    const handlers = installSwMock({ hasController: true });
    render(<ServiceWorkerUpdater />);
    await Promise.resolve();

    expect(handlers.controllerchange).toBeDefined();
    handlers.controllerchange!();

    expect(reloadMock).toHaveBeenCalledTimes(1);
  });

  it('reloads at most once even if controllerchange fires repeatedly (update case)', async () => {
    const handlers = installSwMock({ hasController: true });
    render(<ServiceWorkerUpdater />);
    await Promise.resolve();

    handlers.controllerchange!();
    handlers.controllerchange!();
    handlers.controllerchange!();

    expect(reloadMock).toHaveBeenCalledTimes(1);
  });
});

/**
 * One banner, two states (David, 2026-12-20). Download: a staged mapping of the
 * SW lifecycle to a percentage that reaches 100% at `installed` (see
 * PROGRESS_PCT). Activation (after Reload, or when the new worker activates on
 * its own): no percentage, a full bar, and "Refresh if stuck" in place of
 * Reload. These tests drive a mocked waiting/updating SW through its lifecycle,
 * plus the error state on `redundant`.
 */

type Worker = {
  state: ServiceWorkerState;
  addEventListener: (t: string, cb: () => void) => void;
  postMessage: ReturnType<typeof vi.fn>;
  /** Mutate state + fire the registered `statechange` listener (React-safe). */
  fire: (s: ServiceWorkerState) => void;
};

function makeWorker(initial: ServiceWorkerState): Worker {
  let onStateChange: (() => void) | undefined;
  const worker: Worker = {
    state: initial,
    addEventListener: (t, cb) => {
      if (t === 'statechange') onStateChange = cb;
    },
    postMessage: vi.fn(),
    fire(s) {
      worker.state = s;
      act(() => {
        onStateChange?.();
      });
    },
  };
  return worker;
}

// Installs a navigator.serviceWorker whose registration exposes `worker` as its
// waiting SW, with an existing controller so the update prompt (which is gated
// on a genuine controller SWAP) actually mounts.
function installUpdatingSw(worker: Worker) {
  const swMock = {
    controller: {} as ServiceWorker,
    addEventListener: () => {},
    removeEventListener: () => {},
    getRegistration: () =>
      Promise.resolve({
        waiting: worker,
        installing: null,
        addEventListener: () => {},
        update: () => Promise.resolve(),
      }),
    getRegistrations: () => Promise.resolve([]),
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: swMock,
  });
}

describe('ServiceWorkerUpdater — update progress gauge', () => {
  let originalLocation: Location;

  beforeEach(() => {
    originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, reload: vi.fn() },
    });
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });

    delete (navigator as any).serviceWorker;
    vi.restoreAllMocks();
  });

  // aria-valuenow reflects the staged mapping at each download state. The
  // component reads target.state on mount, so seeding the waiting worker at the
  // desired state exercises the mapping without firing transitions.
  it.each<[ServiceWorkerState, number, string]>([
    ['parsed', 10, 'Preparing…'],
    ['installing', 40, 'Downloading update…'],
    ['installed', 100, 'Update ready'],
  ])('renders %s at %i%%', async (state, expectedPct, label) => {
    installUpdatingSw(makeWorker(state));
    render(<ServiceWorkerUpdater />);

    const bar = await waitFor(() => screen.getByRole('progressbar'));
    expect(bar.getAttribute('aria-valuenow')).toBe(String(expectedPct));
    expect(bar.getAttribute('aria-valuemin')).toBe('0');
    expect(bar.getAttribute('aria-valuemax')).toBe('100');
    expect(bar.getAttribute('aria-label')).toBe('Update progress');
    // The staged label + percentage are surfaced alongside the bar.
    const banner = screen.getAllByRole('status')[0];
    expect(banner.textContent).toContain(label);
    expect(banner.textContent).toContain(`${expectedPct}%`);
    expect(banner.getAttribute('data-phase')).toBe('download');
  });

  it('is fully loaded at installed: Update ready at 100%, never stuck short of it', async () => {
    const worker = makeWorker('installing');
    installUpdatingSw(worker);
    render(<ServiceWorkerUpdater />);

    const bar = await waitFor(() => screen.getByRole('progressbar'));
    expect(bar.getAttribute('aria-valuenow')).toBe('40');

    worker.fire('installed');
    expect(bar.getAttribute('aria-valuenow')).toBe('100');
    const banner = screen.getByTestId('sw-update-banner');
    // With the toasts, above every overlay (Z.toast, v2.0.10).
    expect(Number(banner.parentElement!.style.zIndex)).toBe(Z.toast);
    expect(Z.toast).toBeGreaterThan(Z.overlayMax);
    expect(banner.textContent).toContain('A new version is available.');
    expect(banner.textContent).toContain('Update ready');
    expect(banner.textContent).toContain('100%');
    // At 'installed' the Reload button is enabled.
    const reload = screen.getByRole('button', { name: 'Reload' });
    expect(reload.hasAttribute('disabled')).toBe(false);
  });

  it('switches the same banner to its activation state on Reload, with Refresh if stuck inside it', async () => {
    const worker = makeWorker('installed');
    installUpdatingSw(worker);
    render(<ServiceWorkerUpdater />);

    await waitFor(() => screen.getByRole('button', { name: 'Reload' }));
    act(() => {
      screen.getByRole('button', { name: 'Reload' }).click();
    });
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });

    // One banner, now in its second state: no percentage, no Reload, the escape
    // hatch inside it, and no separate banner below.
    expect(screen.getAllByRole('status')).toHaveLength(1);
    const banner = screen.getByTestId('sw-update-banner');
    expect(banner.getAttribute('data-phase')).toBe('activating');
    expect(banner.textContent).toContain('Updating to the new version…');
    expect(banner.textContent).toContain('Activating update…');
    expect(banner.textContent).not.toMatch(/\d+%/);
    expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();
    const bar = screen.getByRole('progressbar');
    expect(bar.hasAttribute('aria-valuenow')).toBe(false);
    expect((bar.firstElementChild as HTMLElement).style.width).toBe('100%');

    // No auto-reload: nothing happens until the worker activates or the user bails.
    expect(window.location.reload).not.toHaveBeenCalled();
    act(() => {
      screen.getByRole('button', { name: 'Refresh if stuck' }).click();
    });
    expect(window.location.reload).toHaveBeenCalledTimes(1);
    // The worker activating afterwards does not reload a second time.
    worker.fire('activated');
    expect(window.location.reload).toHaveBeenCalledTimes(1);
  });

  it('reloads once the new worker activates, showing Update activated meanwhile', async () => {
    const worker = makeWorker('installed');
    installUpdatingSw(worker);
    render(<ServiceWorkerUpdater />);

    await waitFor(() => screen.getByRole('button', { name: 'Reload' }));
    act(() => {
      screen.getByRole('button', { name: 'Reload' }).click();
    });
    worker.fire('activating');
    expect(screen.getByTestId('sw-update-banner').textContent).toContain('Activating update…');
    worker.fire('activated');
    expect(screen.getByTestId('sw-update-banner').textContent).toContain('Update activated');
    expect(window.location.reload).toHaveBeenCalledTimes(1);
  });

  it.each<[ServiceWorkerState, string]>([
    ['activating', 'Activating update…'],
    ['activated', 'Update activated'],
  ])('shows the activation state when the new worker is already %s (another tab accepted)', async (state, label) => {
    installUpdatingSw(makeWorker(state));
    render(<ServiceWorkerUpdater />);
    const banner = await waitFor(() => screen.getByTestId('sw-update-banner'));
    expect(banner.getAttribute('data-phase')).toBe('activating');
    expect(banner.textContent).toContain(label);
    expect(banner.textContent).not.toMatch(/\d+%/);
    expect(screen.getByRole('button', { name: 'Refresh if stuck' })).toBeTruthy();
  });

  it('shows the error state (full error bar) when the update becomes redundant', async () => {
    const worker = makeWorker('installing');
    installUpdatingSw(worker);
    render(<ServiceWorkerUpdater />);

    await waitFor(() => screen.getByRole('progressbar'));
    worker.fire('redundant');

    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('100');
    expect(bar.getAttribute('aria-label')).toBe('Update failed');

    const banner = screen.getAllByRole('status')[0];
    expect(banner.textContent).toContain('Update failed');

    // The primary action turns into an enabled "Refresh" that reloads the page.
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    expect(refresh.hasAttribute('disabled')).toBe(false);
    act(() => {
      refresh.click();
    });
    expect((window.location.reload as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);
  });
});
