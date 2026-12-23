// @vitest-environment jsdom
/**
 * Tests for CodeFileTree.tsx — Phase 16 file-visibility grayed-render logic
 * (todo 2026-05-26, D-tests).
 *
 * Covers the `showNonRenderable` behavior added by the file-visibility
 * feature:
 *   - showNonRenderable=false → only `classifyFile(...) === 'renderable'`
 *     blobs are in the tree; grayed blobs are absent.
 *   - showNonRenderable=true  → grayed blobs render disabled (opacity 0.5,
 *     cursor not-allowed, aria-disabled) with the "not yet supported" tooltip.
 *   - Grayed rows are inert: click never opens the file, right-click never
 *     opens the context menu, and no hover [Edit] button appears (even with
 *     canPush).
 *   - Folders are NEVER grayed regardless of their children's classifications.
 *   - The empty-state message renders when a section holds only grayed files
 *     and showNonRenderable=false.
 *
 * `classifyFile` (profile-schemas.ts) is the REAL implementation — the tests
 * rely on its extension allowlist (.ts/.tsx renderable; .png/.woff/.svg
 * grayed). Only `useFilePermissions` is mocked (per-test canPush branch),
 * mirroring CodeFileEditor.test.tsx.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { TreeEntry } from '@/models/RepoCache';

vi.mock('@/hooks/useFilePermissions', () => ({ useFilePermissions: vi.fn() }));

import { CodeFileTree } from './CodeFileTree';
import { useFilePermissions } from '@/hooks/useFilePermissions';

const permMock = useFilePermissions as ReturnType<typeof vi.fn>;

// src/index.ts + src/app.tsx → renderable; src/logo.png + src/font.woff → grayed.
const mixedFiles: TreeEntry[] = [
  { path: 'src/index.ts', type: 'blob', sha: 'a' },
  { path: 'src/app.tsx', type: 'blob', sha: 'b' },
  { path: 'src/logo.png', type: 'blob', sha: 'c' },
  { path: 'src/font.woff', type: 'blob', sha: 'd' },
];

/** Base props; `owner/name/branch` omitted → read-only (canPush impossible). */
function baseProps(overrides: Partial<React.ComponentProps<typeof CodeFileTree>> = {}) {
  return {
    project_id: 'proj-1',
    files: mixedFiles,
    root_path: 'src',
    showNonRenderable: false,
    onOpenFile: vi.fn(),
    ...overrides,
  } as React.ComponentProps<typeof CodeFileTree>;
}

/** v2-mode props (owner/name/branch present) so canPush can activate. */
function v2Props(overrides: Partial<React.ComponentProps<typeof CodeFileTree>> = {}) {
  return baseProps({ owner: 'acme', name: 'team', branch: 'main', ...overrides });
}

describe('CodeFileTree — file-visibility grayed render (D-tests)', () => {
  beforeEach(() => {
    permMock.mockReset();
    permMock.mockReturnValue({ state: 'ready', canPush: false });
  });

  it('showNonRenderable=false → only renderable blobs are in the tree', () => {
    render(<CodeFileTree {...baseProps({ showNonRenderable: false })} />);
    expect(screen.getByText('index.ts')).toBeTruthy();
    expect(screen.getByText('app.tsx')).toBeTruthy();
    expect(screen.queryByText('logo.png')).toBeNull();
    expect(screen.queryByText('font.woff')).toBeNull();
  });

  it('showNonRenderable=true → grayed blobs are rendered alongside renderable ones', () => {
    render(<CodeFileTree {...baseProps({ showNonRenderable: true })} />);
    expect(screen.getByText('index.ts')).toBeTruthy();
    expect(screen.getByText('logo.png')).toBeTruthy();
    expect(screen.getByText('font.woff')).toBeTruthy();
  });

  it('grayed rows render disabled (opacity 0.5, cursor not-allowed, aria-disabled)', () => {
    render(<CodeFileTree {...baseProps({ showNonRenderable: true })} />);
    const btn = screen.getByText('logo.png') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    expect(btn.style.cursor).toBe('not-allowed');
    // The row wrapper carries the reduced opacity.
    expect(btn.parentElement?.style.opacity).toBe('0.5');
  });

  it('grayed rows carry the "not yet supported" tooltip', () => {
    render(<CodeFileTree {...baseProps({ showNonRenderable: true })} />);
    const row = screen.getByText('logo.png').parentElement as HTMLElement;
    expect(row.getAttribute('title')).toBe('File type not yet supported for inline view');
  });

  it('clicking a grayed row does NOT call onOpenFile (renderable rows still do)', () => {
    const onOpenFile = vi.fn();
    render(<CodeFileTree {...baseProps({ showNonRenderable: true, onOpenFile })} />);

    fireEvent.click(screen.getByText('logo.png'));
    expect(onOpenFile).not.toHaveBeenCalled();

    // Positive control — the wiring works for renderable rows.
    fireEvent.click(screen.getByText('index.ts'));
    expect(onOpenFile).toHaveBeenCalledWith('src/index.ts');
  });

  it('right-clicking a grayed row does NOT open the context menu (canPush=true)', () => {
    permMock.mockReturnValue({ state: 'ready', canPush: true });
    render(<CodeFileTree {...v2Props({ showNonRenderable: true })} />);

    fireEvent.contextMenu(screen.getByText('logo.png'));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByText('Rename...')).toBeNull();
  });

  it('no hover [Edit] button appears over grayed rows even with canPush', () => {
    permMock.mockReturnValue({ state: 'ready', canPush: true });
    render(<CodeFileTree {...v2Props({ showNonRenderable: true })} />);

    // Hovering a grayed row surfaces no Edit affordance …
    fireEvent.mouseEnter(screen.getByText('logo.png').parentElement as HTMLElement);
    expect(screen.queryByLabelText('Edit logo.png')).toBeNull();

    // … but a renderable row does (proves canPush is genuinely active).
    fireEvent.mouseEnter(screen.getByText('index.ts').parentElement as HTMLElement);
    expect(screen.getByLabelText('Edit index.ts')).toBeTruthy();
  });

  it('folders are NEVER grayed even when they contain only grayed files', () => {
    const nested: TreeEntry[] = [
      { path: 'src/assets/logo.png', type: 'blob', sha: 'x' }, // grayed leaf
      { path: 'src/index.ts', type: 'blob', sha: 'y' },
    ];
    render(<CodeFileTree {...baseProps({ files: nested, showNonRenderable: true })} />);
    const folderBtn = screen.getByText(/assets/) as HTMLButtonElement;
    expect(folderBtn.disabled).toBe(false);
    expect(folderBtn.getAttribute('aria-disabled')).toBeNull();
  });

  it('renders the empty-state when a section holds only grayed files and showNonRenderable=false', () => {
    const onlyGrayed: TreeEntry[] = [
      { path: 'src/logo.png', type: 'blob', sha: 'a' },
      { path: 'src/icon.svg', type: 'blob', sha: 'b' },
    ];
    render(<CodeFileTree {...baseProps({ files: onlyGrayed, showNonRenderable: false })} />);
    expect(screen.getByText(/No files yet under src/)).toBeTruthy();
    expect(screen.queryByText('logo.png')).toBeNull();
  });
});

describe('CodeFileTree — a refused rename never shows a code', () => {
  beforeEach(() => {
    permMock.mockReset();
    permMock.mockReturnValue({ state: 'ready', canPush: true });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  async function rename(status: number, body: unknown) {
    global.fetch = vi.fn(async () => ({ ok: false, status, json: async () => body })) as unknown as typeof fetch;
    render(<CodeFileTree {...v2Props()} />);
    fireEvent.contextMenu(screen.getByText('index.ts'));
    fireEvent.click(screen.getByText('Rename...'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'main.ts' } });
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    return screen.findByRole('alert');
  }

  it('a refused name (400 invalid_path) says "That name can\'t be used. Choose another name."', async () => {
    const alert = await rename(400, { error: 'invalid_path' });
    expect(alert.textContent).toBe("That name can't be used. Choose another name.");
  });

  it('any other refusal keeps the approved fallback, never the code', async () => {
    const alert = await rename(500, { error: 'write_failed', detail: 'x' });
    expect(alert.textContent).toBe('Could not save that change. Try again.');
  });

  it('a template sentence shows as it is', async () => {
    const alert = await rename(400, { error: 'Path must be 1,024 characters or fewer.' });
    expect(alert.textContent).toBe('Path must be 1,024 characters or fewer.');
  });
});
