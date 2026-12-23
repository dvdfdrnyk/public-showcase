// @vitest-environment jsdom
/**
 * Tests for DeleteProjectModal.tsx — the two-mode destructive confirm.
 *
 *  - mode="archive": reversible soft archive → PATCH {status:'archived'}
 *  - mode="delete" (default): permanent hard delete → DELETE (cascades server-side)
 *
 * Mirrors the ImportFromGitHubModal.test.tsx pattern — jsdom env directive,
 * vi.fn() stub for global fetch, fireEvent for interactions.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import DeleteProjectModal from './DeleteProjectModal';
import type { ProjectListItem } from '@/types/project';

function mockResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

const project = {
  _id: 'proj-1',
  title: 'Doomed Project',
  contributors: [],
} as unknown as ProjectListItem;

beforeEach(() => {
  global.fetch = vi.fn() as unknown as typeof fetch;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderModal(mode?: 'archive' | 'delete') {
  const onSuccess = vi.fn();
  const onClose = vi.fn();
  render(
    <DeleteProjectModal
      isOpen
      mode={mode}
      project={project}
      accounts={[]}
      onSuccess={onSuccess}
      onClose={onClose}
    />,
  );
  return { onSuccess, onClose };
}

describe('DeleteProjectModal — archive mode', () => {
  it('shows reversible-archive copy and PATCHes status to archived on confirm', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(200, { project: { _id: 'proj-1', status: 'archived' } }),
    );
    const { onSuccess, onClose } = renderModal('archive');

    expect(screen.getByRole('heading', { name: /Archive Project/i })).toBeTruthy();
    // Archive copy promises reversibility — and never says "delete"
    expect(screen.getByText(/keeps all threads, tasks, and history/i)).toBeTruthy();
    expect(screen.getByText(/Restore it any time/i)).toBeTruthy();
    expect(screen.queryByText(/cannot be undone/i)).toBeNull();
    // NO type-to-confirm friction in archive mode: no input, button live at once
    expect(screen.queryByLabelText(/type the project name/i)).toBeNull();
    expect(
      (screen.getByRole('button', { name: /^Archive Project$/i }) as HTMLButtonElement).disabled,
    ).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: /^Archive Project$/i }));
    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledWith('proj-1');
    });
    expect(onClose).toHaveBeenCalled();

    const [url, init] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe('/api/projects/proj-1');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body)).toEqual({ status: 'archived' });
  });
});

describe('DeleteProjectModal — delete mode (default)', () => {
  it('shows permanent-delete copy and calls DELETE after the title is typed', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(200, { project: { _id: 'proj-1' } }),
    );
    const { onSuccess, onClose } = renderModal(); // default mode

    expect(screen.getByRole('heading', { name: /Delete Project/i })).toBeTruthy();
    // Delete copy is explicit about permanence and cascade
    expect(screen.getByText(/cannot be undone/i)).toBeTruthy();
    expect(screen.getByText(/Permanently delete/i)).toBeTruthy();

    // Type-to-confirm gate: type the exact title, then confirm
    fireEvent.change(screen.getByLabelText(/type the project name/i), {
      target: { value: 'Doomed Project' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Delete Forever/i }));
    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledWith('proj-1');
    });
    expect(onClose).toHaveBeenCalled();

    const [url, init] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe('/api/projects/proj-1');
    expect(init.method).toBe('DELETE');
  });

  it('keeps Delete Forever disabled until the typed title matches exactly', () => {
    renderModal('delete');
    const button = screen.getByRole('button', { name: /Delete Forever/i }) as HTMLButtonElement;
    const input = screen.getByLabelText(/type the project name/i);

    // Empty: locked
    expect(button.disabled).toBe(true);

    // Wrong text: locked
    fireEvent.change(input, { target: { value: 'Doomed Projec' } });
    expect(button.disabled).toBe(true);

    // Case mismatch: locked (match is case-sensitive), and clicking does nothing
    fireEvent.change(input, { target: { value: 'doomed project' } });
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(global.fetch).not.toHaveBeenCalled();

    // Exact match: unlocked
    fireEvent.change(input, { target: { value: 'Doomed Project' } });
    expect(button.disabled).toBe(false);

    // Surrounding whitespace is trimmed — still unlocked
    fireEvent.change(input, { target: { value: '  Doomed Project  ' } });
    expect(button.disabled).toBe(false);
  });

  it('surfaces a server error inline (never its code) and does not call onSuccess', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(500, { error: 'boom_failed' }),
    );
    const { onSuccess } = renderModal('delete');

    fireEvent.change(screen.getByLabelText(/type the project name/i), {
      target: { value: 'Doomed Project' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Delete Forever/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('Failed to delete project. Please try again.');
    });
    expect(screen.getByRole('alert').textContent).not.toMatch(/boom|500/);
    expect(onSuccess).not.toHaveBeenCalled();
  });
});

describe('DeleteProjectModal — the demo copy refuses a sample project\'s delete', () => {
  it('closes without a message of its own: the demo toast is the one message', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: false,
      status: 403,
      headers: new Headers({ 'x-demo-blocked': 'sampleDelete' }),
      json: async () => ({ error: 'Demo copy: deleting a sample project is switched off in the demo.' }),
    } as Response);
    const { onSuccess, onClose } = renderModal('delete');
    fireEvent.change(screen.getByLabelText(/type the project name/i), { target: { value: 'Doomed Project' } });
    fireEvent.click(screen.getByRole('button', { name: /Delete Forever/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('DeleteProjectModal — the confirm field', () => {
  it('holds at most the title limit (120), or the title itself when it is longer', () => {
    renderModal('delete');
    expect((screen.getByPlaceholderText('Doomed Project') as HTMLInputElement).maxLength).toBe(120);
    cleanup();
    const longTitle = 'L'.repeat(150);
    render(
      <DeleteProjectModal
        isOpen
        mode="delete"
        project={{ ...project, title: longTitle } as unknown as ProjectListItem}
        accounts={[]}
        onSuccess={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect((screen.getByPlaceholderText(longTitle) as HTMLInputElement).maxLength).toBe(150);
  });
});
