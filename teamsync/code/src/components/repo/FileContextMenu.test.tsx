// @vitest-environment jsdom
/**
 * Tests for FileContextMenu.tsx (Plan 12-04 T4).
 *
 * Three real assertions covering the D-17 non-optimistic delete flow.
 * it.todo placeholders for portal positioning, click-outside, Esc — all
 * deferred to Plan 12-06 manual UAT.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { FileContextMenu } from './FileContextMenu';

function renderMenu(overrides: {
  canPush?: boolean;
  onRename?: () => void;
  onDelete?: (p: string) => void;
  onDismiss?: () => void;
} = {}) {
  const onRename = overrides.onRename ?? vi.fn();
  const onDelete = overrides.onDelete ?? vi.fn();
  const onDismiss = overrides.onDismiss ?? vi.fn();
  const result = render(
    <FileContextMenu
      projectId="proj-1"
      filePath="docs/architecture.md"
      fileSha="abc1234"
      branch="main"
      canPush={overrides.canPush ?? true}
      position={{ x: 100, y: 100 }}
      onRename={onRename}
      onDelete={onDelete}
      onDismiss={onDismiss}
    />,
  );
  return { onRename, onDelete, onDismiss, result };
}

describe('FileContextMenu (Plan 12-04 T4 — D-17 non-optimistic delete)', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(global, 'fetch') as ReturnType<typeof vi.spyOn>;
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('renders Rename + Delete items when canPush=true', () => {
    renderMenu({ canPush: true });
    expect(screen.getByRole('menuitem', { name: /Rename/i })).toBeDefined();
    expect(screen.getByRole('menuitem', { name: /^Delete$/i })).toBeDefined();
  });

  it('Delete triggers confirmation; Cancel dismisses without API call', () => {
    renderMenu({ canPush: true });
    fireEvent.click(screen.getByRole('menuitem', { name: /^Delete$/i }));
    // Confirmation copy appears.
    expect(
      screen.getByText(/Delete architecture\.md\? This will commit the deletion/i),
    ).toBeDefined();
    // Cancel goes back to the menu items without calling fetch.
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('menuitem', { name: /^Delete$/i })).toBeDefined();
  });

  it('Delete confirmation → 200 response → onDelete called with deleted path', async () => {
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ sha: 'newCommit', deleted: true }),
    } as Response);

    const onDelete = vi.fn();
    const onDismiss = vi.fn();
    renderMenu({ canPush: true, onDelete, onDismiss });

    fireEvent.click(screen.getByRole('menuitem', { name: /^Delete$/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm delete/i }));
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/projects/proj-1/repo/file/write');
    expect(init.method).toBe('DELETE');
    expect(JSON.parse(init.body as string)).toEqual({
      path: 'docs/architecture.md',
      sha: 'abc1234',
    });
    expect(onDelete).toHaveBeenCalledWith('docs/architecture.md');
    expect(onDismiss).toHaveBeenCalled();
  });

  it.todo('returns null when canPush=false (defensive gate)');
  it.todo('click-outside the menu dismisses (after open-event settles)');
  it.todo('Esc key dismisses');
  it.todo('portal mounts the menu under document.body');
  it.todo('non-200 response surfaces inline error and keeps menu open');
});
