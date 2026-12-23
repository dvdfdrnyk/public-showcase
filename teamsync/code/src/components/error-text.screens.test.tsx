// @vitest-environment jsdom
/**
 * No screen shows an error code, a status number or developer text (David,
 * 2026-12-20). For each screen the sweep touched: a coded refusal shows the
 * screen's approved fallback (and never the code or the status), and an
 * approved-template sentence from the server still shows as it is.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import { FileContextMenu } from './repo/FileContextMenu';
import { RemoteDivergedModal } from './repo/RemoteDivergedModal';
import { EditorErrorBoundary } from './repo/EditorErrorBoundary';
import ObsidianModeToggle from './wikilink/ObsidianModeToggle';
import EnableModulePanel from './modules/EnableModulePanel';
import ContentModuleView from './modules/ContentModuleView';
import { EmailFailuresPanel } from './admin/EmailFailuresPanel';
import ThreadModal from './ThreadModal';
import ReplyComposer from './ReplyComposer';
import DeleteProjectModal from './DeleteProjectModal';
import GlobalError from '@/app/global-error';
import ErrorPage from '@/app/error';
import { InvalidYmlBanner } from './repo/InvalidYmlBanner';
import ThreadCard from './ThreadCard';
import DigestPage from '@/app/digest/page';
import TodoSection from './TodoSection';
import { FileContentPane } from './repo/FileContentPane';
import type { ModuleHost } from '@/lib/modules/protocol';
import type { ProjectListItem } from '@/types/project';

const TEMPLATE = 'Path must be 1,024 characters or fewer.';
/** Anything a screen must never show. */
const LEAK = /_failed|invalid_|rate_limited|HTTP|\(\d{3}\)|\b[45]\d\d\b|boom|must be active/;

let fetchMock: ReturnType<typeof vi.fn>;

function answer(status: number, body: unknown) {
  return { ok: status < 300, status, headers: new Headers(), json: async () => body } as unknown as Response;
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function expectAlert(text: string) {
  const alert = await screen.findByRole('alert');
  await waitFor(() => expect(alert.textContent).toBe(text));
  expect(alert.textContent).not.toMatch(LEAK);
}

describe('repo: delete a file', () => {
  function renderMenu() {
    render(
      <FileContextMenu
        projectId="p1"
        filePath="docs/a.md"
        fileSha="sha"
        branch="main"
        canPush
        position={{ x: 0, y: 0 }}
        onRename={vi.fn()}
        onDelete={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
  }

  it('a coded refusal says "Could not delete this file. Try again.", never "Could not delete: invalid_path"', async () => {
    fetchMock.mockResolvedValue(answer(400, { error: 'invalid_path' }));
    renderMenu();
    await expectAlert('Could not delete this file. Try again.');
  });

  it('a template sentence shows as it is', async () => {
    fetchMock.mockResolvedValue(answer(400, { error: TEMPLATE }));
    renderMenu();
    await expectAlert(TEMPLATE);
  });

  it('a network failure shows the same sentence, not the exception text', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    renderMenu();
    await expectAlert('Could not delete this file. Try again.');
  });
});

describe('repo: merge after the remote changed', () => {
  function renderModal() {
    render(
      <RemoteDivergedModal
        isOpen
        filePath="docs/a.md"
        remoteSha="abcdef12"
        localContent="mine"
        ancestorContent="base"
        baseSha="sha"
        projectId="p1"
        branch="main"
        onMerged={vi.fn()}
        onConflictsPresent={vi.fn()}
        onSaveAsNewFile={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Merge and save' }));
  }

  it('"Merge failed: HTTP 500" becomes the approved merge sentence', async () => {
    fetchMock.mockResolvedValue(answer(500, {}));
    renderModal();
    await expectAlert('Could not merge the changes. Your changes are still here; try again.');
  });

  it('a 429 says "Too many attempts. Try again later."', async () => {
    fetchMock.mockResolvedValue(answer(429, { error: 'rate_limited' }));
    renderModal();
    await expectAlert('Too many attempts. Try again later.');
  });
});

describe('repo: the editor crashing', () => {
  function Throws(): React.ReactElement {
    throw new Error('Cannot read properties of undefined (reading "doc")');
  }

  it('shows its own sentence, never the crash message', () => {
    render(
      <EditorErrorBoundary>
        <Throws />
      </EditorErrorBoundary>,
    );
    expect(screen.getByText(/Editor crashed; reload to recover/)).toBeTruthy();
    expect(screen.queryByText(/Cannot read properties/)).toBeNull();
    // Nor in the browser console (React's own dev logging aside, the boundary writes a tag only).
    const own = (console.error as unknown as ReturnType<typeof vi.fn>).mock.calls.filter((c) => String(c[0]).startsWith('[EditorErrorBoundary]'));
    expect(own.length).toBeGreaterThan(0);
    expect(JSON.stringify(own)).not.toMatch(/Cannot read properties/);
  });
});

describe('Obsidian mode: writing .gitignore', () => {
  it('"Failed: invalid_body" becomes "Could not update .gitignore. Try again."', async () => {
    fetchMock.mockResolvedValue(answer(400, { error: 'invalid_body' }));
    render(<ObsidianModeToggle project_id="p1" mode="gitignored" />);
    fireEvent.click(screen.getByRole('button', { name: 'Write .obsidian/ to .gitignore' }));
    const status = await screen.findByRole('status');
    expect(status.textContent).toBe('Could not update .gitignore. Try again.');
  });
});

describe('modules', () => {
  it('Enable: "enable_failed_400" becomes "Could not enable this module. Try again."', async () => {
    fetchMock.mockResolvedValue(answer(400, { error: 'invalid_source_url' }));
    render(
      <EnableModulePanel
        manifest={{ id: 'org.example.guides', name: 'Guides', permissions: ['read.repos'] }}
        firstParty
        onClose={vi.fn()}
        onEnabled={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Enable' }));
    await expectAlert('Could not enable this module. Try again.');
  });

  it('content: a failed fetch says it could not load, without the code', async () => {
    const host = { request: vi.fn(async () => Promise.reject(new Error('content_fetch_failed_500'))) } as unknown as ModuleHost;
    render(<ContentModuleView host={host} />);
    await expectAlert("Could not load this module's content. Try again.");
  });
});

describe('Settings → Email failures', () => {
  it('a refused load says "Could not load email failures. Try again.", never "Request failed (500)"', async () => {
    fetchMock.mockResolvedValue(answer(500, { error: 'invalid_query' }));
    render(<EmailFailuresPanel />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(await screen.findByText('Error: Could not load email failures. Try again.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/invalid_query|\(500\)/);
  });
});

describe('threads and replies', () => {
  it('New thread: "invalid_body" becomes the form\'s own sentence', async () => {
    fetchMock.mockResolvedValue(answer(400, { error: 'invalid_body' }));
    render(<ThreadModal isOpen projectId="p1" onSuccess={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText("Press Tab to autofill today's date"), { target: { value: 'Synopsis' } });
    fireEvent.click(screen.getByRole('button', { name: /Create|Post|Save/i }));
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeTruthy();
    expect(screen.queryByText(/invalid_body/)).toBeNull();
  });

  it('New thread: a template sentence shows as it is', async () => {
    fetchMock.mockResolvedValue(answer(400, { error: 'Synopsis must be 2,000 characters or fewer.' }));
    render(<ThreadModal isOpen projectId="p1" onSuccess={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText("Press Tab to autofill today's date"), { target: { value: 'Synopsis' } });
    fireEvent.click(screen.getByRole('button', { name: /Create|Post|Save/i }));
    expect(await screen.findByText('Synopsis must be 2,000 characters or fewer.')).toBeTruthy();
  });

  it('Reply: a 429 says "Too many attempts. Try again later."', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/accounts' ? answer(200, { accounts: [] }) : answer(429, { error: 'rate_limited' }),
    );
    render(<ReplyComposer threadId="t1" onSuccess={vi.fn()} onToastError={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText('Write a reply... (markdown supported)'), { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: /Reply|Post|Send/i }));
    expect(await screen.findByText('Too many attempts. Try again later.')).toBeTruthy();
    expect(screen.queryByText(/rate_limited/)).toBeNull();
  });
});

describe('archive / delete a project', () => {
  it('developer text from the route ("status must be …") becomes the modal\'s own sentence', async () => {
    fetchMock.mockResolvedValue(answer(400, { error: 'status must be active, paused or archived' }));
    render(
      <DeleteProjectModal
        isOpen
        mode="archive"
        project={{ _id: 'p1', title: 'Doomed', contributors: [] } as unknown as ProjectListItem}
        accounts={[]}
        onSuccess={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Archive/i }));
    await expectAlert('Failed to archive project. Please try again.');
  });
});

describe('the last-resort error page', () => {
  it('shows its own sentence, never the error\'s message or digest, nor logs them in the browser', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = Object.assign(new Error('TypeError: x is undefined at handler'), { digest: 'abc123digest' });
    // global-error renders <html>; render its body into a container.
    const { container } = render(<GlobalError error={error} reset={vi.fn()} />, { container: document.createElement('div') });
    expect(container.textContent).toContain('A critical error occurred and the application could not recover.');
    expect(container.innerHTML).not.toContain('x is undefined');
    expect(container.innerHTML).not.toContain('abc123digest');
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/abc123digest|x is undefined/);
  });

  it('the segment error page shows its own message only: no digest, no message, nothing in the console', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = Object.assign(new Error('secret developer detail'), { digest: 'abc123digest' });
    const { container } = render(<ErrorPage error={error} reset={vi.fn()} />);
    expect(container.textContent).toContain('An unexpected error occurred while loading this page.');
    expect(container.innerHTML).not.toContain('abc123digest');
    expect(container.innerHTML).not.toContain('secret developer detail');
    expect(container.textContent).not.toContain('Reference');
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/abc123digest|secret developer detail/);
  });
});

describe('Tasks: Save Progress', () => {
  async function saveWith(status: number, body: unknown) {
    fetchMock.mockResolvedValue(answer(status, body));
    render(<TodoSection projectId="p1" initialTodos={[]} onShowToast={vi.fn()} />);
    const input = screen.getByPlaceholderText('Add new Task Header…') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'First' } });
    fireEvent.submit(input.closest('form')!);
    fireEvent.click(screen.getByRole('button', { name: 'Save Progress' }));
  }

  it('"Error 400" / a code becomes "Could not save. Try again."', async () => {
    await saveWith(400, { error: 'invalid_todos' });
    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/invalid_todos|Error 400/);
  });

  it('a template sentence shows as it is', async () => {
    await saveWith(400, { error: 'A project can have at most 200 tasks.' });
    expect(await screen.findByText('A project can have at most 200 tasks.')).toBeTruthy();
  });
});

describe('repo: viewing a file', () => {
  it('a refused load says "Could not load this file.", never the status', async () => {
    fetchMock.mockResolvedValue(answer(500, {}));
    render(
      <FileContentPane
        projectId="p1"
        owner="acme"
        name="team"
        path="docs/a.md"
        canPush={false}
        resolveWikilink={() => ({ kind: 'unresolved' }) as never}
        onWikilinkNavigate={vi.fn()}
      />,
    );
    expect(await screen.findByText('Could not load this file.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\(500\)/);
  });
});

describe('the digest page', () => {
  it('a refused load says "Could not load the digest. Try again.", never "Request failed: 500"', async () => {
    fetchMock.mockResolvedValue(answer(500, {}));
    render(<DigestPage />);
    expect(await screen.findByText('Could not load the digest. Try again.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Request failed|500/);
  });
});

describe('synopsis characters the server refuses', () => {
  const RTL_OVERRIDE = '\u202E';

  it('New thread: refused before sending, with the approved sentence', async () => {
    render(<ThreadModal isOpen projectId="p1" onSuccess={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText("Press Tab to autofill today's date"), { target: { value: `Plan ${RTL_OVERRIDE}b` } });
    fireEvent.click(screen.getByRole('button', { name: /Create|Post|Save/i }));
    expect(await screen.findByText('The synopsis cannot contain control or invisible formatting characters.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('New thread: line breaks and tabs are allowed, as on the server', async () => {
    fetchMock.mockResolvedValue(answer(200, { thread: {} }));
    render(<ThreadModal isOpen projectId="p1" onSuccess={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText("Press Tab to autofill today's date"), { target: { value: 'a\tb' } });
    fireEvent.click(screen.getByRole('button', { name: /Create|Post|Save/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByText('The synopsis cannot contain control or invisible formatting characters.')).toBeNull();
  });

  it('inline edit: refused before sending, the edit stays open', () => {
    fetchMock.mockResolvedValue(answer(200, { accounts: [] }));
    const onToastError = vi.fn();
    render(
      <ThreadCard
        thread={{
          _id: 't1',
          project_id: 'p1',
          source: 'manual',
          author_id: 'u1',
          authorship: { origin: 'manual', modified_by: null, modified_at: null, edit_count: 0 },
          synopsis: 'Old',
          synopsis_history: [],
          body: '',
          replies: [],
          is_pinned: false,
          created_at: '2026-12-01T00:00:00.000Z',
          updated_at: '2026-12-01T00:00:00.000Z',
        }}
        accountsMap={new Map()}
        currentUserId="u1"
        onThreadUpdated={vi.fn()}
        onToastError={onToastError}
        onDelete={vi.fn()}
        collapseAllToken={0}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit synopsis' }));
    const input = screen.getByDisplayValue('Old');
    fireEvent.change(input, { target: { value: `New${RTL_OVERRIDE}` } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onToastError).toHaveBeenCalledWith('The synopsis cannot contain control or invisible formatting characters.');
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/synopsis'))).toHaveLength(0);
    expect(screen.getByDisplayValue(`New${RTL_OVERRIDE}`)).toBeTruthy();
  });
});

describe('.team-sync.yml problems', () => {
  it('the banner shows its approved sentence, then one approved sentence per problem', () => {
    sessionStorage.clear();
    render(
      <InvalidYmlBanner
        project_id="p1"
        profile="coding"
        problems={[
          { severity: 'error', code: 'missing_classification', variant: 'empty' },
          { severity: 'error', code: 'unknown_top_level_key', subject: `colour\u202E${'x'.repeat(200)}` },
          // An older server's stray message must never render.
          { severity: 'warn', code: 'invalid_gsd_value', message: 'gsd must be a boolean (got string); ignoring.' } as never,
        ]}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert.querySelector('p')!.textContent).toBe(
      'Project’s .team-sync.yml has errors. Showing default coding rendering. Fix the file in your repo to apply overrides.',
    );
    const items = [...screen.getByTestId('yml-problems').querySelectorAll('li')].map((li) => li.textContent!);
    expect(items[0]).toBe("classification can't be empty. Give it a value such as coding.");
    expect(items[1]).toMatch(/^TeamSync doesn't know the setting colourx+…\. Remove it or check its spelling\.$/);
    expect(items[1]).not.toContain('\u202E');
    expect(items[2]).toBe('gsd must be true or false.');
    expect(alert.textContent).not.toMatch(/got string|ignoring|invalid_gsd_value|missing_classification|unknown_top_level_key/);
  });

  it('with no problems passed, the banner shows its sentence alone', () => {
    sessionStorage.clear();
    render(<InvalidYmlBanner project_id="p2" profile="outreach" />);
    expect(screen.getByRole('alert').textContent).toContain('.team-sync.yml has errors. Showing default outreach rendering.');
    expect(screen.queryByTestId('yml-problems')).toBeNull();
  });
});
