// @vitest-environment jsdom
/**
 * Tests for RemoteDivergedModal.tsx (Plan 12-04 T5).
 *
 * Three real assertions covering the D-06 three-action flow + the merge
 * response branches. it.todo placeholders cover the visual UAT scenarios
 * (focus trap, click-outside, Esc, 422 inline error) deferred to 12-06.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { RemoteDivergedModal } from './RemoteDivergedModal';

function renderModal(overrides: {
  onMerged?: (r: { sha: string; htmlUrl: string }) => void;
  onConflictsPresent?: (c: string, n: number) => void;
  onSaveAsNewFile?: () => void;
  onCancel?: () => void;
} = {}) {
  const onMerged = overrides.onMerged ?? vi.fn();
  const onConflictsPresent = overrides.onConflictsPresent ?? vi.fn();
  const onSaveAsNewFile = overrides.onSaveAsNewFile ?? vi.fn();
  const onCancel = overrides.onCancel ?? vi.fn();
  render(
    <RemoteDivergedModal
      isOpen={true}
      filePath="docs/architecture.md"
      remoteSha="def56789"
      localContent={'local edits\n'}
      ancestorContent={'original\n'}
      baseSha="abc1234"
      projectId="proj-1"
      branch="main"
      onMerged={onMerged}
      onConflictsPresent={onConflictsPresent}
      onSaveAsNewFile={onSaveAsNewFile}
      onCancel={onCancel}
    />,
  );
  return { onMerged, onConflictsPresent, onSaveAsNewFile, onCancel };
}

describe('RemoteDivergedModal (Plan 12-04 T5 — D-06 three-action flow)', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(global, 'fetch') as ReturnType<typeof vi.spyOn>;
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('Merge action POSTs to /merge and calls onMerged on status:merged', async () => {
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'merged',
        sha: 'merged-sha',
        htmlUrl: 'https://github.com/x/y/blob/main/docs/architecture.md',
      }),
    } as Response);

    const onMerged = vi.fn();
    renderModal({ onMerged });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Merge and save/i }));
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/projects/proj-1/repo/merge');
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body as string);
    expect(body).toEqual({
      path: 'docs/architecture.md',
      local_content: 'local edits\n',
      ancestor_content: 'original\n',
      base_sha: 'abc1234',
    });
    expect(onMerged).toHaveBeenCalledWith({
      sha: 'merged-sha',
      htmlUrl: 'https://github.com/x/y/blob/main/docs/architecture.md',
    });
  });

  it('Merge action calls onConflictsPresent when status:conflicts_present', async () => {
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'conflicts_present',
        sha: null,
        merged_content: '<<<<<<< local\nlocal\n=======\nremote\n>>>>>>> remote\n',
        conflict_count: 1,
      }),
    } as Response);

    const onConflictsPresent = vi.fn();
    renderModal({ onConflictsPresent });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Merge and save/i }));
    });

    expect(onConflictsPresent).toHaveBeenCalledWith(
      '<<<<<<< local\nlocal\n=======\nremote\n>>>>>>> remote\n',
      1,
    );
  });

  it('Save-as-new-file action invokes onSaveAsNewFile callback', () => {
    const onSaveAsNewFile = vi.fn();
    renderModal({ onSaveAsNewFile });

    fireEvent.click(screen.getByRole('button', { name: /Save as new file/i }));
    expect(onSaveAsNewFile).toHaveBeenCalledTimes(1);
  });

  it.todo('Cancel action invokes onCancel');
  it.todo('422 response shows inline "unresolved markers" error');
  it.todo('Esc key calls onCancel when not in-flight');
  it.todo('Esc key is ignored while merge is in-flight');
  it.todo('click-outside the modal calls onCancel');
});
