// @vitest-environment jsdom
/**
 * Tests for the v2.0.6 CONTROLLED ContextFilesPanel.
 *
 * The panel no longer POSTs on attach — it's a presentational surface over a
 * `string[]`: `onAdd(path)` (via the RepoPathInput autocomplete) and
 * `onRemove(path)` are LOCAL draft callbacks the parent owns. `useRepoPaths`
 * still fetches `/repo/paths` for suggestions. The dual-syntax read surface
 * (plain path vs `[[wikilink]]`) is unchanged.
 *
 * The wikilink resolver hook is mocked so no network/timers run for resolution.
 * `fetch` is stubbed and routed by URL (`/repo/paths` → the autocomplete source).
 * Each test uses a unique project_id because useRepoPaths memoizes its path list
 * in a module cache.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ContextFilesPanel from './ContextFilesPanel';
import { COUNT, TEXT } from '@/lib/limits';

// Mock the resolver hook — synchronous 'resolved' for every target, no fetch.
vi.mock('@/hooks/useWikilinkResolver', () => ({
  useWikilinkResolver: () => ({
    resolve: (target: string) => ({ kind: 'resolved' as const, path: `${target}.md` }),
    prewarm: vi.fn().mockResolvedValue(undefined),
    ready: true,
  }),
}));

// DisambiguationPicker is irrelevant here — stub it out.
vi.mock('@/components/wikilink/DisambiguationPicker', () => ({
  default: () => null,
}));

/** Route the mocked fetch by URL: GET repo/paths returns the given path list. */
function makeFetchMock(opts?: { paths?: string[] }) {
  const paths = opts?.paths ?? [];
  return vi.fn((url: string) => {
    if (String(url).includes('/repo/paths')) {
      return Promise.resolve({ ok: true, json: async () => ({ paths }) });
    }
    return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
  });
}

describe('ContextFilesPanel (v2.0.6 controlled)', () => {
  beforeEach(() => {
    // Default mock so useRepoPaths' mount fetch never hits a real (undefined) fetch.
    vi.stubGlobal('fetch', makeFetchMock());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('Test 1: typing a path + clicking +Attach calls onAdd (trimmed) — no network write', () => {
    const fetchMock = makeFetchMock();
    vi.stubGlobal('fetch', fetchMock);
    const onAdd = vi.fn();

    render(<ContextFilesPanel project_id="ctx-1" contextFiles={[]} onAdd={onAdd} />);

    fireEvent.change(screen.getByLabelText('Context file path'), {
      target: { value: '  docs/new.md  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: /\+attach/i }));

    expect(onAdd).toHaveBeenCalledWith('docs/new.md');
    // No POST — context files are a local draft mutation now.
    expect(
      fetchMock.mock.calls.some((c) => String(c[0]).includes('/context-files')),
    ).toBe(false);
  });

  it('Test 2: autocomplete suggests existing repo paths; clicking a suggestion calls onAdd', async () => {
    const fetchMock = makeFetchMock({ paths: ['docs/guide.md', 'src/index.ts'] });
    vi.stubGlobal('fetch', fetchMock);
    const onAdd = vi.fn();

    render(<ContextFilesPanel project_id="ctx-2" contextFiles={[]} onAdd={onAdd} />);

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some((c) => String(c[0]).includes('/repo/paths')),
      ).toBe(true),
    );

    const input = screen.getByLabelText('Context file path');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'guide' } });

    const option = await screen.findByRole('option', { name: 'docs/guide.md' });
    fireEvent.click(option);

    expect(onAdd).toHaveBeenCalledWith('docs/guide.md');
  });

  it('Test 3: a path not in the repo warns but still calls onAdd (allowed)', async () => {
    const fetchMock = makeFetchMock({ paths: ['docs/guide.md'] });
    vi.stubGlobal('fetch', fetchMock);
    const onAdd = vi.fn();

    render(<ContextFilesPanel project_id="ctx-3" contextFiles={[]} onAdd={onAdd} />);

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some((c) => String(c[0]).includes('/repo/paths')),
      ).toBe(true),
    );

    fireEvent.change(screen.getByLabelText('Context file path'), {
      target: { value: 'docs/brand-new.md' },
    });

    // Non-blocking "not in the repo" warning shows...
    expect(screen.getByText(/not in the repo/i)).toBeTruthy();
    // ...but +Attach is enabled and still adds the typed path.
    const button = screen.getByRole('button', { name: /\+attach/i });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);

    expect(onAdd).toHaveBeenCalledWith('docs/brand-new.md');
  });

  it('Test 4: +Attach is disabled for an empty path', () => {
    render(<ContextFilesPanel project_id="ctx-4" contextFiles={[]} onAdd={vi.fn()} />);
    const button = screen.getByRole('button', { name: /\+attach/i });
    expect((button as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Context file path'), {
      target: { value: 'docs/ok.md' },
    });
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it('Test 5: onRemove renders a × per entry and fires with the path', () => {
    const onRemove = vi.fn();
    render(
      <ContextFilesPanel
        project_id="ctx-5"
        contextFiles={['docs/a.md']}
        onRemove={onRemove}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove docs/a.md' }));
    expect(onRemove).toHaveBeenCalledWith('docs/a.md');
  });

  it('Test 6: read-only mount (no onAdd/onRemove) — no add field, no × buttons', () => {
    render(<ContextFilesPanel project_id="ctx-6" contextFiles={['docs/a.md']} />);
    expect(screen.queryByLabelText('Context file path')).toBeNull();
    expect(screen.queryByRole('button', { name: /\+attach/i })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove docs/a.md' })).toBeNull();
  });

  it('Test 7: dual-syntax read surface preserved — plain path still renders as a link', () => {
    const onOpenFile = vi.fn();
    render(
      <ContextFilesPanel
        project_id="ctx-7"
        contextFiles={['docs/plain.md']}
        onOpenFile={onOpenFile}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'docs/plain.md' }));
    expect(onOpenFile).toHaveBeenCalledWith('docs/plain.md');
  });
});

describe('ContextFilesPanel — input limits', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', makeFetchMock());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('the path field takes at most the context-path limit', () => {
    render(<ContextFilesPanel project_id="ctx-lim-1" contextFiles={[]} onAdd={vi.fn()} />);
    expect((screen.getByLabelText('Context file path') as HTMLInputElement).maxLength).toBe(TEXT.contextPath);
  });

  it('at the context-file limit the field closes, with the shared message, and nothing more is added', () => {
    const onAdd = vi.fn();
    const full = Array.from({ length: COUNT.contextFiles }, (_, i) => `docs/f${i}.md`);
    render(<ContextFilesPanel project_id="ctx-lim-2" contextFiles={full} onAdd={onAdd} />);
    const field = screen.getByLabelText('Context file path') as HTMLInputElement;
    expect(field.disabled).toBe(true);
    expect(screen.getByText('An issue can have at most 100 context files.')).toBeTruthy();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('a repo path longer than the limit is never suggested', async () => {
    const long = `docs/${'x'.repeat(TEXT.contextPath)}.md`;
    vi.stubGlobal('fetch', makeFetchMock({ paths: [long, 'docs/short.md'] }));
    render(<ContextFilesPanel project_id="ctx-lim-3" contextFiles={[]} onAdd={vi.fn()} />);
    const input = screen.getByLabelText('Context file path');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'docs' } });
    expect(await screen.findByRole('option', { name: 'docs/short.md' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: long })).toBeNull();
  });
});
