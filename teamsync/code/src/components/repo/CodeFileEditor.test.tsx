// @vitest-environment jsdom
/**
 * Tests for CodeFileEditor.tsx (Plan 12-04 T6).
 *
 * Four real assertions covering the gating + save-flow contracts:
 *   1. Save button disabled when !isDirty.
 *   2. Save button disabled when canPush=false (read-only banner shown).
 *   3. Successful save fires SavedToast + BroadcastChannel post.
 *   4. 409 response opens the RemoteDivergedModal.
 *
 * Mocks:
 *   - useFilePermissions (the hook itself; spied per-test for state branches).
 *   - @uiw/react-codemirror (the CodeMirror canvas — jsdom can't render it
 *     properly; we replace with a controlled <textarea> that mirrors the
 *     onChange + value contract so onChange-driven isDirty still works).
 *   - global.fetch (per-test resolved values).
 *   - global.BroadcastChannel (constructor + postMessage + close spies).
 *
 * The it.todo placeholders cover the integration UAT scenarios deferred
 * to Plan 12-06 (lazy language reconfigure, branch-protected PR redirect,
 * conflict-marker preflight, RenameFileModal save-as-new flow).
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

// The extensions the editor last passed to CodeMirror (read by the length-guard test).
const captured = vi.hoisted(() => ({ extensions: [] as unknown[] }));

// The length guard, as a marker the test can find in the extensions.
vi.mock('@/components/codemirror-max-length', () => ({
  maxDocLength: (max: number) => ({ maxDocLength: max }),
}));

// Mock @uiw/react-codemirror BEFORE importing CodeFileEditor.
vi.mock('@uiw/react-codemirror', () => {
  const React = require('react');
  const MockCM = React.forwardRef(function MockCM(
    props: {
      value: string;
      onChange?: (v: string) => void;
      editable?: boolean;
      readOnly?: boolean;
      extensions?: unknown[];
    },
    ref: React.Ref<unknown>,
  ) {
    captured.extensions = props.extensions ?? [];
    // Expose a minimal view-like object so the lazy language reconfigure
    // effect can call view.dispatch() without throwing in tests.
    React.useImperativeHandle(ref, () => ({
      view: { dispatch: () => {} },
    }));
    return React.createElement('textarea', {
      'data-testid': 'mock-codemirror',
      value: props.value,
      onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) =>
        props.onChange?.(e.target.value),
      readOnly: props.readOnly,
    });
  });
  return { default: MockCM };
});

// Mock the permissions hook — per-test resolved value.
vi.mock('@/hooks/useFilePermissions', () => {
  return {
    useFilePermissions: vi.fn(),
  };
});

// Import AFTER mocks so they take effect.
import { CodeFileEditor } from './CodeFileEditor';
import { useFilePermissions } from '@/hooks/useFilePermissions';
import { BYTES, TEXT } from '@/lib/limits';
import { REPO_TEXT } from './repo-text';

const useFilePermissionsMock = useFilePermissions as ReturnType<typeof vi.fn>;

function defaultProps() {
  return {
    projectId: 'proj-1',
    repo: { owner: 'acme', name: 'team' },
    branch: 'main',
    filePath: 'docs/architecture.md',
    initialContent: '# Original\n',
    initialSha: 'abc1234',
    themeMode: 'dark' as const,
    onClose: vi.fn(),
  };
}

describe('CodeFileEditor (Plan 12-04 T6 — gating + save flow)', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;
  let bcInstances: Array<{ postMessage: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; channel: string }>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(global, 'fetch') as ReturnType<typeof vi.spyOn>;

    bcInstances = [];
    // Stub BroadcastChannel constructor.
    class MockBroadcastChannel {
      postMessage = vi.fn();
      close = vi.fn();
      onmessage: ((ev: MessageEvent) => void) | null = null;
      name: string;
      constructor(name: string) {
        this.name = name;
        bcInstances.push({
          postMessage: this.postMessage,
          close: this.close,
          channel: name,
        });
      }
      addEventListener() {}
      removeEventListener() {}
    }
    (global as unknown as { BroadcastChannel: typeof BroadcastChannel }).BroadcastChannel =
      MockBroadcastChannel as unknown as typeof BroadcastChannel;
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    vi.restoreAllMocks();
  });

  it('Save button is disabled when !isDirty (initial state)', () => {
    useFilePermissionsMock.mockReturnValue({
      state: 'ready',
      canPush: true,
      branchProtected: false,
      refetch: vi.fn(),
    });

    render(<CodeFileEditor {...defaultProps()} />);
    const saveBtn = screen.getByRole('button', { name: /Save & push/i }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
  });

  it('Save button is replaced by read-only banner when canPush=false', () => {
    useFilePermissionsMock.mockReturnValue({
      state: 'ready',
      canPush: false,
      branchProtected: false,
      refetch: vi.fn(),
    });

    render(<CodeFileEditor {...defaultProps()} />);
    // No Save & push button.
    expect(screen.queryByRole('button', { name: /Save & push/i })).toBeNull();
    // Read-only banner present.
    expect(screen.getByText(/read-only access/i)).toBeDefined();
    // Close button present (not Cancel — terminology shifts in read-only).
    expect(screen.getByRole('button', { name: /^Close$/i })).toBeDefined();
  });

  it('Successful save (200) fires SavedToast + BroadcastChannel self_pushed post', async () => {
    useFilePermissionsMock.mockReturnValue({
      state: 'ready',
      canPush: true,
      branchProtected: false,
      refetch: vi.fn(),
    });
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        sha: 'commit-sha-1',
        htmlUrl: 'https://github.com/acme/team/blob/main/docs/architecture.md',
      }),
    } as Response);

    render(<CodeFileEditor {...defaultProps()} />);

    // Dirty the editor so the Save button enables.
    const textarea = screen.getByTestId('mock-codemirror') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '# Edited\n' } });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save & push/i }));
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/projects/proj-1/repo/file/write');
    expect(init.method).toBe('PUT');
    const body = JSON.parse(init.body as string);
    expect(body.path).toBe('docs/architecture.md');
    expect(body.content).toBe('# Edited\n');
    expect(body.sha).toBe('abc1234');

    // SavedToast rendered with the commit URL.
    expect(screen.getByText(/Saved to acme\/team/)).toBeDefined();
    const viewLink = screen.getByText(/View commit/) as HTMLAnchorElement;
    expect(viewLink.getAttribute('href')).toBe(
      'https://github.com/acme/team/commit/commit-sha-1',
    );

    // BroadcastChannel self_pushed message was posted on the right channel,
    // and channel.close() ran (RESEARCH Q13).
    const bc = bcInstances.find((b) => b.channel === 'project_repo:acme/team');
    expect(bc).toBeDefined();
    expect(bc!.postMessage).toHaveBeenCalledWith({
      kind: 'self_pushed',
      repo: { owner: 'acme', name: 'team' },
      path: 'docs/architecture.md',
      new_sha: 'commit-sha-1',
    });
    expect(bc!.close).toHaveBeenCalled();
  });

  it('409 response opens RemoteDivergedModal with remote_sha', async () => {
    useFilePermissionsMock.mockReturnValue({
      state: 'ready',
      canPush: true,
      branchProtected: false,
      refetch: vi.fn(),
    });
    fetchSpy.mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ conflict: true, remote_sha: 'remote-sha-9876abcd' }),
    } as Response);

    render(<CodeFileEditor {...defaultProps()} />);

    const textarea = screen.getByTestId('mock-codemirror') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '# Edited\n' } });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save & push/i }));
    });

    // RemoteDivergedModal renders the divergence title + Merge button.
    expect(screen.getByText(/Remote has new changes/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /Merge and save/i })).toBeDefined();
    // Short-form remote sha (first 8 chars) shown inside the modal body —
    // wrapped in a <code> so query by the code element.
    const codes = document.querySelectorAll('code');
    const hasShortSha = Array.from(codes).some((c) => c.textContent === 'remote-s');
    expect(hasShortSha).toBe(true);
  });

  it('second save in the same session sends the BLOB sha from the first save (content_sha), not the commit sha', async () => {
    useFilePermissionsMock.mockReturnValue({
      state: 'ready',
      canPush: true,
      branchProtected: false,
      refetch: vi.fn(),
    });
    fetchSpy
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ sha: 'commit-sha-1', content_sha: 'blob-sha-1', htmlUrl: 'x' }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ sha: 'commit-sha-2', content_sha: 'blob-sha-2', htmlUrl: 'x' }),
      } as Response);

    render(<CodeFileEditor {...defaultProps()} />);
    const textarea = screen.getByTestId('mock-codemirror') as HTMLTextAreaElement;

    fireEvent.change(textarea, { target: { value: '# Edited once\n' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save & push/i }));
    });
    fireEvent.change(textarea, { target: { value: '# Edited twice\n' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save & push/i }));
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const first = JSON.parse((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body as string);
    const second = JSON.parse((fetchSpy.mock.calls[1] as [string, RequestInit])[1].body as string);
    expect(first.sha).toBe('abc1234');
    expect((fetchSpy.mock.calls[1] as [string, RequestInit])[1].method).toBe('PUT');
    expect(second.sha).toBe('blob-sha-1');
    expect(second.content).toBe('# Edited twice\n');
    // The View commit link still uses the COMMIT sha.
    expect((screen.getByText(/View commit/) as HTMLAnchorElement).getAttribute('href')).toBe(
      'https://github.com/acme/team/commit/commit-sha-2',
    );
  });

  it('after a clean merge the editor shows the merged text and the next save sends the merged BLOB sha', async () => {
    useFilePermissionsMock.mockReturnValue({
      state: 'ready',
      canPush: true,
      branchProtected: false,
      refetch: vi.fn(),
    });
    const merged = '# Edited again\nremote line\n';
    fetchSpy
      // Save 1 succeeds.
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ sha: 'commit-sha-1', content_sha: 'blob-sha-1', htmlUrl: 'x' }),
      } as Response)
      // Save 2: someone edited the file on GitHub meanwhile.
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: async () => ({ conflict: true, remote_sha: 'remote-sha-9876abcd' }),
      } as Response)
      // Merge and save: clean merge.
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: 'merged',
          sha: 'merge-commit-sha',
          content_sha: 'merged-blob-sha',
          merged_content: merged,
          htmlUrl: 'x',
          hadConflicts: false,
        }),
      } as Response)
      // Save 3.
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ sha: 'commit-sha-3', content_sha: 'blob-sha-3', htmlUrl: 'x' }),
      } as Response);

    render(<CodeFileEditor {...defaultProps()} />);
    const textarea = screen.getByTestId('mock-codemirror') as HTMLTextAreaElement;

    fireEvent.change(textarea, { target: { value: '# Edited\n' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save & push/i }));
    });
    fireEvent.change(textarea, { target: { value: '# Edited again\n' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save & push/i }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Merge and save/i }));
    });

    // The merge's ancestor is what save 1 committed, named by save 1's blob sha.
    const [mergeUrl, mergeInit] = fetchSpy.mock.calls[2] as [string, RequestInit];
    expect(mergeUrl).toBe('/api/projects/proj-1/repo/merge');
    expect(JSON.parse(mergeInit.body as string)).toEqual({
      path: 'docs/architecture.md',
      local_content: '# Edited again\n',
      ancestor_content: '# Edited\n',
      base_sha: 'blob-sha-1',
    });

    // The editor now shows the merged file.
    expect(textarea.value).toBe(merged);

    fireEvent.change(textarea, { target: { value: `${merged}more\n` } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save & push/i }));
    });
    const save3 = JSON.parse((fetchSpy.mock.calls[3] as [string, RequestInit])[1].body as string);
    expect(save3.sha).toBe('merged-blob-sha');
    expect(save3.content).toBe(`${merged}more\n`);
  });

  it('the file content is length-guarded at BYTES.repoFile; the commit message stops at TEXT.commitMessage', () => {
    useFilePermissionsMock.mockReturnValue({
      state: 'ready',
      canPush: true,
      branchProtected: false,
      refetch: vi.fn(),
    });
    render(<CodeFileEditor {...defaultProps()} />);
    expect(captured.extensions).toContainEqual({ maxDocLength: BYTES.repoFile });

    fireEvent.click(screen.getByRole('button', { name: /Advanced/i }));
    const message = screen.getByLabelText('Commit message') as HTMLTextAreaElement;
    expect(message.maxLength).toBe(TEXT.commitMessage);
    // Pasted control characters are dropped; newline and tab stay.
    fireEvent.change(message, { target: { value: 'fix\u0000 the\u001b thing\n\tdetail' } });
    expect(message.value).toBe('fix the thing\n\tdetail');
  });

  it('a default commit message built from a very long path is clipped to TEXT.commitMessage when sent', async () => {
    useFilePermissionsMock.mockReturnValue({
      state: 'ready',
      canPush: true,
      branchProtected: false,
      refetch: vi.fn(),
    });
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ sha: 'c', content_sha: 'b', htmlUrl: 'x' }),
    } as Response);
    const longPath = `docs/${'a'.repeat(1_010)}.md`;
    render(<CodeFileEditor {...defaultProps()} filePath={longPath} />);
    fireEvent.change(screen.getByTestId('mock-codemirror'), { target: { value: '# Edited\n' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save & push/i }));
    });
    const body = JSON.parse((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.message).toBe(`docs(${longPath}): update via team-sync`.slice(0, TEXT.commitMessage));
    expect(body.message.length).toBe(TEXT.commitMessage);
  });

  it('the size sentence states BYTES.repoFile exactly', () => {
    expect(REPO_TEXT.tooLarge).toBe(`This file is too large to save here. The limit is ${BYTES.repoFile / 1_000_000} MB.`);
    expect(REPO_TEXT.tooLarge).toBe('This file is too large to save here. The limit is 1 MB.');
  });

  it.each([
    [400, { error: 'invalid_path' }, "This file name or folder can't be used. Choose another name."],
    [413, { error: 'payload_too_large' }, 'This file is too large to save here. The limit is 1 MB.'],
    [422, { error: 'unsupported_file_type' }, 'Could not save the file. Your changes are still here; try again.'],
    [500, {}, 'Could not save the file. Your changes are still here; try again.'],
    [429, { error: 'rate_limited' }, 'Too many attempts. Try again later.'],
    [400, { error: 'Commit message must be 1,000 characters or fewer.' }, 'Commit message must be 1,000 characters or fewer.'],
  ])('a %i save refusal (%j) shows "%s", never a code or the status', async (status, body, shown) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    useFilePermissionsMock.mockReturnValue({ state: 'ready', canPush: true, branchProtected: false, refetch: vi.fn() });
    fetchSpy.mockResolvedValueOnce({ ok: false, status, json: async () => body } as Response);
    render(<CodeFileEditor {...defaultProps()} />);
    fireEvent.change(screen.getByTestId('mock-codemirror'), { target: { value: '# Edited\n' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Save & push/i }));
    });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe(shown);
    expect(alert.textContent).not.toMatch(/Save failed|HTTP|_|\b4\d\d\b|\b5\d\d\b/);
  });

  it('a permissions load failure never shows the status', () => {
    useFilePermissionsMock.mockReturnValue({ state: 'error', error: 'HTTP 500', refetch: vi.fn() });
    render(<CodeFileEditor {...defaultProps()} />);
    expect(screen.getByText('Could not check your access to this repository. Try again.')).toBeDefined();
    expect(screen.queryByText(/HTTP 500/)).toBeNull();
  });

  it.todo('loading state renders skeleton');
  it.todo('error state renders fallback + Retry button');
  it.todo('branchProtected=true renders Submit via PR → link to perm.requiredPrUrl');
  it.todo('Mod-s keymap triggers save (currently exercised only via button click)');
  it.todo('conflict markers in local content trigger pre-flight inline error');
  it.todo('lazy language reconfigure dispatches StateEffect.appendConfig for non-markdown files');
  it.todo('Save-as-new-file flow opens RenameFileModal with prefillSuffix="-copy"');
  it.todo('Advanced toggle reveals 2-line commit-message textarea');
});
