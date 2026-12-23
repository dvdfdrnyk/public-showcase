// @vitest-environment jsdom
/**
 * Tests for WikilinkBuildBar — the REPO-tab live progress bar for the background
 * wikilink-index build. Polls GET /api/projects/[id]/repo/wikilink-status.
 *
 * Cases:
 *   1. building + known total → renders the bar with the live "X / N files · P%".
 *   2. idle → renders nothing.
 *   3. building but total still 0 (count not yet known) → renders nothing.
 */

import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { WikilinkBuildBar } from './WikilinkBuildBar';

function stubStatus(json: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => json }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WikilinkBuildBar', () => {
  it('renders a progress bar with the live fraction while building', async () => {
    stubStatus({ state: 'building', done: 5, total: 20 });
    render(<WikilinkBuildBar projectId="p1" />);

    await waitFor(() => expect(screen.getByRole('status')).toBeTruthy());
    const bar = screen.getByRole('status');
    expect(bar.textContent).toContain('5 / 20 files');
    expect(bar.textContent).toContain('25%'); // 5/20
    expect(bar.getAttribute('aria-label')).toBe(
      'Building wikilink index, 5 of 20 files',
    );
  });

  it('renders nothing when no build is in progress (idle)', async () => {
    stubStatus({ state: 'idle', done: 0, total: 0 });
    const { container } = render(<WikilinkBuildBar projectId="p1" />);

    await waitFor(() => expect(fetch).toHaveBeenCalled());
    // Let the resolved poll flush before asserting absence.
    await Promise.resolve();
    expect(screen.queryByRole('status')).toBeNull();
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing while building before the file count is known (total 0)', async () => {
    stubStatus({ state: 'building', done: 0, total: 0 });
    render(<WikilinkBuildBar projectId="p1" />);

    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
