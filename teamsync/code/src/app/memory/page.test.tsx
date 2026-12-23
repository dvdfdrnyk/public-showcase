// @vitest-environment jsdom
/**
 * The Memory page (app/memory/page.tsx), in both copies:
 *   - the intro addresses no one by name (a demo visitor is named after their
 *     access code), and the page no longer asks who is signed in;
 *   - the demo copy explains what the memory library is for
 *     (components/memory/MemoryLibraryAbout.tsx), the real copy doesn't;
 *   - in the demo, browsing, opening a memory and composing a pack work
 *     against the sample library (served here from the bundled snapshot, as
 *     the route serves it from demo_base);
 *   - the demo's error card has no Retry and no GitHub prerequisite; the real
 *     copy's is unchanged.
 */
import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, waitFor } from '@testing-library/react';
import MemoryPickerPage from './page';
import { MEMORY_LIBRARY_ABOUT } from '@/components/memory/MemoryLibraryAbout';
import { DEMO_MEMORY_REGISTRY } from '@/demo/memory/registry';
import { buildCatalog, fetchSubtagManifest, readMemory, type RegistryReadFile } from '@/lib/memory-registry/registry';
import { setReducedMotion } from '@/test-utils/reduced-motion';

const VISITOR = '3CXG-YT68';
const files = new Map(DEMO_MEMORY_REGISTRY.files.map((f) => [f.path, f.content ?? '']));
const readFile: RegistryReadFile = async (p) => files.get(p) ?? null;
let catalogBody: unknown;

const PROJECTS = [
  { _id: 'p-mobile', title: 'Harbor Mobile 2.0', slug: 'harbor-mobile-2', github_repos: [{ owner: 'teamsync-sample-co', name: 'harbor-mobile' }] },
  { _id: 'p-tokens', title: 'Design Tokens', slug: 'design-tokens', github_repos: [{ owner: 'teamsync-sample-co', name: 'design-tokens' }] },
];

let registryStatus = 200;
const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url === '/api/auth/me') return Response.json({ user: { name: VISITOR } });
  if (url === '/api/projects') return Response.json({ projects: PROJECTS });
  if (url.startsWith('/api/memory/registry?file=')) {
    const rel = decodeURIComponent(url.slice('/api/memory/registry?file='.length));
    const dir = rel.slice(0, rel.lastIndexOf('/'));
    const fm = await readMemory(readFile, { dir, file: rel.slice(rel.lastIndexOf('/') + 1) });
    return fm ? Response.json({ file: rel, frontmatter: fm }) : Response.json({ error: 'memory_not_found' }, { status: 404 });
  }
  if (url === '/api/memory/registry') {
    if (registryStatus !== 200) {
      return Response.json(
        { error: 'registry_unreachable', location: { owner: 'example-org', name: 'claude-memory-registry', ref: 'main' } },
        { status: registryStatus },
      );
    }
    return Response.json(catalogBody);
  }
  return new Response('{}', { status: 404 });
});

function setDemo(on: boolean) {
  if (on) document.documentElement.dataset.demo = '1';
  else delete document.documentElement.dataset.demo;
}

const intro = () => screen.getByText(/Browse the shared Claude-memory library and compose a pack/);

beforeAll(async () => {
  const location = { owner: DEMO_MEMORY_REGISTRY.owner, name: DEMO_MEMORY_REGISTRY.name, ref: DEMO_MEMORY_REGISTRY.ref };
  catalogBody = { ...(await buildCatalog({ readFile, location, hydrate: true })), subtagManifest: await fetchSubtagManifest(readFile) };
});

beforeEach(() => {
  registryStatus = 200;
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  setDemo(false);
  vi.unstubAllGlobals();
});

describe('the intro', () => {
  it('addresses no one by name, in either copy, and does not ask who is signed in', async () => {
    for (const demo of [false, true]) {
      setDemo(demo);
      render(<MemoryPickerPage />);
      await screen.findByRole('checkbox', { name: 'coding-conventions' });
      expect(intro().textContent).toMatch(/^Browse the shared Claude-memory library and compose a pack\. Globals are/);
      expect(document.body.textContent).not.toContain(VISITOR);
      expect(fetchMock.mock.calls.map(([u]) => String(u))).not.toContain('/api/auth/me');
      cleanup();
    }
  });
});

describe('what the memory library is for', () => {
  it('is explained in the demo copy, before the intro', async () => {
    setDemo(true);
    render(<MemoryPickerPage />);
    const about = screen.getByTestId('memory-library-about');
    for (const text of MEMORY_LIBRARY_ABOUT) expect(within(about).getByText(text)).toBeTruthy();
    expect(about.compareDocumentPosition(intro()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await screen.findByRole('checkbox', { name: 'coding-conventions' });
  });

  it('is not added to the real copy', async () => {
    render(<MemoryPickerPage />);
    await screen.findByRole('checkbox', { name: 'coding-conventions' });
    expect(screen.queryByTestId('memory-library-about')).toBeNull();
  });

  it('is in the approved voice: full sentences, team admin, no Please, no raw codes', () => {
    for (const text of MEMORY_LIBRARY_ABOUT) {
      expect(text).toMatch(/^[A-Z].*\.$/);
      expect(text).not.toMatch(/please|\/teamsync:|`/i);
    }
    expect(MEMORY_LIBRARY_ABOUT.join(' ')).toContain('a team admin');
  });

  it('opens by saying plainly that the real library is not connected and these are samples (David, 2026-12-20)', () => {
    expect(MEMORY_LIBRARY_ABOUT[0]).toBe(
      'This demo is not connected to a real memory library, so the memories below are samples. In TeamSync, the library lives in a GitHub repository that your team shares, and a team admin chooses which one.',
    );
  });

  it('then explains the library, in David\'s order (2026-12-20)', () => {
    expect(MEMORY_LIBRARY_ABOUT).toHaveLength(3);
    expect(MEMORY_LIBRARY_ABOUT[1]).toMatch(/^The memory library holds the memories your team shares with Claude Code\./);
    expect(MEMORY_LIBRARY_ABOUT[2]).toMatch(/^Your team curates the library together\./);
  });
});

describe('Refresh', () => {
  it('is hidden in the demo copy, whose library is a fixed sample', async () => {
    setDemo(true);
    render(<MemoryPickerPage />);
    await screen.findByRole('checkbox', { name: 'coding-conventions' });
    expect(screen.queryByRole('button', { name: /^Refresh/ })).toBeNull();
    expect(screen.getByRole('button', { name: /select all/i })).toBeTruthy();
  });

  it('stays in the real copy', async () => {
    render(<MemoryPickerPage />);
    await screen.findByRole('checkbox', { name: 'coding-conventions' });
    expect(screen.getByRole('button', { name: /^Refresh/ })).toBeTruthy();
  });
});

describe('the sample library in the demo copy', () => {
  it('browses, opens a memory, and composes a pack with the preset of the chosen project', async () => {
    setDemo(true);
    render(<MemoryPickerPage />);

    // Browse: the twelve globals, with descriptions and categories.
    const row = (await screen.findByRole('checkbox', { name: 'commit-message-style' })).closest('label')!;
    expect(screen.getAllByRole('checkbox')).toHaveLength(12);
    expect(within(row).getByText(/Write the subject as a command/)).toBeTruthy();
    expect(screen.getByText('0 selected · 12 of 12 shown')).toBeTruthy();

    // Open a memory.
    fireEvent.click(within(row).getByRole('button', { name: 'Preview' }));
    const dialog = await screen.findByRole('dialog', { name: 'Preview commit-message-style' });
    await waitFor(() => expect(dialog.textContent).toContain('Commit messages follow one style across the team.'));
    expect(fetchMock.mock.calls.map(([u]) => String(u))).toContain(
      `/api/memory/registry?file=${encodeURIComponent('global/feedback_commit_message_style.md')}`,
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));

    // Compose: picking Harbor Mobile 2.0 picks its preset; its memories are mandatory.
    // The Project and Preset lists (5d, C3: TeamSync lists in place of the selects).
    const projectBox = screen.getByRole('combobox', { name: 'Project' });
    const presetBox = screen.getByRole('combobox', { name: 'Preset' });
    fireEvent.click(projectBox);
    const projectList = screen.getByRole('listbox', { name: 'Project' });
    await waitFor(() => expect(within(projectList).getAllByRole('option')).toHaveLength(3));
    fireEvent.click(within(projectList).getByRole('option', { name: 'Harbor Mobile 2.0' }));
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(projectBox.textContent).toBe('Harbor Mobile 2.0');
    expect(presetBox.textContent).toBe('harbor-mobile');
    expect(screen.getByRole('checkbox', { name: 'harbor-mobile-offline-first' })).toHaveProperty('disabled', true);
    expect(screen.getAllByText('Mandatory')).toHaveLength(3);

    fireEvent.click(screen.getByRole('checkbox', { name: 'commit-message-style' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'test-habits' }));
    expect(screen.getByText('/teamsync:import-memory --preset harbor-mobile --globals 3,4')).toBeTruthy();
    expect(screen.getByText(/· preset harbor-mobile \(3 mandatory\) · 2 globals$/)).toBeTruthy();
  });
});

describe('the error card', () => {
  it('in the demo copy: says what went wrong, with no Retry and no GitHub prerequisite', async () => {
    setDemo(true);
    registryStatus = 502;
    render(<MemoryPickerPage />);
    expect(await screen.findByText('The memory registry could not be read.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.queryByText(/TeamSync needs read access/)).toBeNull();
    expect(screen.queryByText(/example-org/)).toBeNull();
  });

  it('in the real copy: unchanged, with the prerequisite and Retry', async () => {
    registryStatus = 502;
    render(<MemoryPickerPage />);
    expect(await screen.findByText('The memory registry could not be read.')).toBeTruthy();
    expect(screen.getByText(/TeamSync needs read access to the claude-memory-registry repository/)).toBeTruthy();
    expect(screen.getByText('example-org/claude-memory-registry@main')).toBeTruthy();
    const calls = () => fetchMock.mock.calls.filter(([u]) => String(u) === '/api/memory/registry').length;
    const before = calls();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(calls()).toBe(before + 1));
  });
});

describe('the filter box', () => {
  it('holds at most TEXT.search (100) characters', async () => {
    render(<MemoryPickerPage />);
    await screen.findByRole('checkbox', { name: 'coding-conventions' });
    expect((screen.getByPlaceholderText('Filter by name or description…') as HTMLInputElement).maxLength).toBe(100);
  });
});

describe('refusals never show a code or a status', () => {
  it('a 429 from the registry says "Too many attempts. Try again later."', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    registryStatus = 429;
    render(<MemoryPickerPage />);
    expect(await screen.findByText('Too many attempts. Try again later.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/rate_limited|registry_unreachable|429/);
  });

  it('a preview the registry refuses says "Could not load this memory. Try again.", never "Could not load (404)."', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: RequestInfo | URL) =>
      String(input).startsWith('/api/memory/registry?file=')
        ? Response.json({ error: 'memory_not_found' }, { status: 404 })
        : original(input),
    );
    try {
      render(<MemoryPickerPage />);
      const row = (await screen.findByRole('checkbox', { name: 'coding-conventions' })).closest('label')!;
      fireEvent.click(within(row).getByRole('button', { name: 'Preview' }));
      const dialog = await screen.findByRole('dialog');
      await waitFor(() => expect(within(dialog).getByText('Could not load this memory. Try again.')).toBeTruthy());
      expect(dialog.textContent).not.toMatch(/404|memory_not_found/);
    } finally {
      fetchMock.mockImplementation(original);
    }
  });
});

describe('v2.0.10 motion: the filter, the categories, the test hooks', () => {
  it('a filter removes the rows that no longer match; clearing it brings them back (reduced motion: at once)', async () => {
    setDemo(true);
    render(<MemoryPickerPage />);
    await screen.findByRole('checkbox', { name: 'commit-message-style' });
    const rows = screen.getByTestId('memory-rows');
    // Flex gap, not space-y margins (5e).
    expect(rows.className).toContain('flex-col');
    expect(rows.className).toContain('gap-2');

    fireEvent.change(screen.getByPlaceholderText('Filter by name or description…'), { target: { value: 'commit' } });
    expect(screen.getByRole('checkbox', { name: 'commit-message-style' })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: 'coding-conventions' })).toBeNull();

    fireEvent.change(screen.getByPlaceholderText('Filter by name or description…'), { target: { value: '' } });
    expect(screen.getByRole('checkbox', { name: 'coding-conventions' })).toBeTruthy();
    expect(screen.getByText('0 selected · 12 of 12 shown')).toBeTruthy();
  });

  it('with motion, a removed row stays while it leaves, then is gone', async () => {
    setReducedMotion(false);
    setDemo(true);
    render(<MemoryPickerPage />);
    await screen.findByRole('checkbox', { name: 'coding-conventions' });
    fireEvent.change(screen.getByPlaceholderText('Filter by name or description…'), { target: { value: 'commit' } });
    // Leaving: still in the page for its 200 ms.
    expect(screen.getByRole('checkbox', { name: 'coding-conventions' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'coding-conventions' })).toBeNull(), { timeout: 2000 });
    expect(screen.getByRole('checkbox', { name: 'commit-message-style' })).toBeTruthy();
  });

  it('"What do these categories mean?" is a button with aria-expanded that opens its definitions', async () => {
    setDemo(true);
    render(<MemoryPickerPage />);
    await screen.findByRole('checkbox', { name: 'coding-conventions' });
    const toggle = screen.getByRole('button', { name: 'What do these categories mean?' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const body = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(body.firstElementChild!.hasAttribute('inert')).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(body.firstElementChild!.hasAttribute('inert')).toBe(false);
  });

  it('has the release check hooks: memory-project-select, memory-preset-select, memory-chips', async () => {
    setDemo(true);
    render(<MemoryPickerPage />);
    await screen.findByRole('checkbox', { name: 'coding-conventions' });
    expect(screen.getByTestId('memory-project-select').getAttribute('role')).toBe('combobox');
    expect(screen.getByTestId('memory-preset-select').getAttribute('role')).toBe('combobox');
    expect(within(screen.getByTestId('memory-chips')).getAllByRole('button').length).toBeGreaterThan(0);
  });
});
