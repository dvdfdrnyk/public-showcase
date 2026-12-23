// @vitest-environment jsdom
/**
 * Tests for ProjectForm.tsx Phase 16 D-21 GitHub-import wiring (Plan 16-04).
 *
 * Scope is the integration seam between the form and the import sub-modal,
 * NOT the modal's internal 5-state machine (covered in
 * ImportFromGitHubModal.test.tsx) and NOT the import route itself (covered
 * in code/src/app/api/projects/import/route.test.ts).
 *
 * Strategy:
 *   - Stub ImportFromGitHubModal via vi.mock to expose a synthetic "fire
 *     onImport" button. The stub mirrors the real props (isOpen, onClose,
 *     onImport) so the form sees an identically-typed component. This lets
 *     us drive the form's import-callback path without re-implementing the
 *     URL → probe → review state machine in test code.
 *   - Stub next/navigation's useRouter to inspect router.push calls (the
 *     201 redirect + 409 navigate-to-existing branches both go through it).
 *   - Stub global.fetch with vi.fn() (msw is not in devDependencies; this
 *     mirrors the convention established in ImportFromGitHubModal.test.tsx).
 *
 * The 9 scenarios mapped to the Plan 16-04 acceptance criteria:
 *
 *   1. Renders 'Import from GitHub' button next to 'Import from Markdown'.
 *   2. Clicking the button mounts the sub-modal (verified via the stub).
 *   3. Successful import populates form fields (title, paths, tags…).
 *   4. Submit with importMeta POSTs to /api/projects/import with _import_meta.
 *   5. 201 response → router.push(redirect_to).
 *   6. 409 already_linked → router.push(`/projects/{project_id}`).
 *   7. Non-2xx error response surfaces to UI via the titleError display.
 *   8. Closing the sub-modal without import keeps the standard create path.
 *   9. Markdown import path unchanged — importMeta does NOT bleed into it.
 */
import React from 'react';
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
} from 'vitest';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  act,
} from '@testing-library/react';
import ProjectForm from './ProjectForm';
import type {
  ImportParsedFields,
  ImportMeta,
} from './ImportFromGitHubModal';

// ─── Module mocks ─────────────────────────────────────────────────────────

// Capture last-rendered modal props so tests can drive onImport / onClose
// without rendering the real 5-state machine.
type ModalProps = {
  isOpen: boolean;
  onClose: () => void;
  onImport: (parsed: ImportParsedFields, meta: ImportMeta) => void;
};
const modalSpy: { lastProps: ModalProps | null } = { lastProps: null };

vi.mock('./ImportFromGitHubModal', async () => {
  return {
    // Default export is the component; the form imports default + named
    // types. The form does `import ImportFromGitHubModal, { type … }` so the
    // mock only needs the default; types are erased.
    default: function ImportFromGitHubModalMock(props: ModalProps) {
      modalSpy.lastProps = props;
      if (!props.isOpen) return null;
      return (
        <div data-testid="import-github-modal-mock">
          <button
            type="button"
            data-testid="modal-mock-fire-import"
            onClick={() => {
              const parsed: ImportParsedFields = {
                title: 'widgets',
                description: 'a widget factory',
                paths: [
                  {
                    path: 'notes/',
                    type: 'git',
                    branch: 'main',
                  },
                  {
                    path: 'docs/',
                    type: 'git',
                    branch: 'main',
                  },
                ],
                tags: [],
                classification: 'outreach',
                tracking_mode: 'manual',
              };
              const meta: ImportMeta = {
                url: 'https://github.com/acme/widgets',
                owner: 'acme',
                name: 'widgets',
                default_branch: 'main',
                yml_exists: false,
                yml_was_malformed: false,
                detected_sections: [
                  { name: 'Notes', path: 'notes/', render: 'list' },
                  { name: 'Docs', path: 'docs/', render: 'file_tree' },
                ],
                classification: 'outreach',
              };
              props.onImport(parsed, meta);
            }}
          >
            fire-import
          </button>
          <button
            type="button"
            data-testid="modal-mock-cancel"
            onClick={() => props.onClose()}
          >
            modal-cancel
          </button>
        </div>
      );
    },
  };
});

// next/navigation useRouter mock — capture push calls. push must be stable
// across rerenders so post-import navigation can be asserted.
const routerPush = vi.fn();
const routerPrefetch = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: routerPush,
    prefetch: routerPrefetch,
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  }),
}));

// ─── Fetch helpers (mirror ImportFromGitHubModal.test.tsx pattern) ────────

function mockResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

// ─── Test scaffolding ─────────────────────────────────────────────────────

function renderForm(overrides: {
  mode?: 'create' | 'edit';
  onSuccess?: (proj: unknown) => void;
  onCancel?: () => void;
} = {}) {
  const onSuccess = overrides.onSuccess ?? vi.fn();
  const onCancel = overrides.onCancel ?? vi.fn();
  render(
    <ProjectForm
      mode={overrides.mode ?? 'create'}
      availableTags={[]}
      onSuccess={onSuccess as never}
      onCancel={onCancel}
    />,
  );
  return { onSuccess, onCancel };
}

beforeEach(() => {
  modalSpy.lastProps = null;
  routerPush.mockReset();
  routerPrefetch.mockReset();
  global.fetch = vi.fn() as unknown as typeof fetch;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ─── Scenario 1: renders 'Import from GitHub' button ──────────────────────

describe('ProjectForm — Phase 16 GitHub-import button rendering', () => {
  it('renders Import from GitHub button next to Import from Markdown in create mode', () => {
    renderForm({ mode: 'create' });
    expect(
      screen.getByRole('button', { name: /Import from Markdown/i }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Import from GitHub/i }),
    ).toBeTruthy();
  });

  it('hides Import from GitHub button in edit mode (route only creates projects)', () => {
    render(
      <ProjectForm
        mode="edit"
        project={{
          _id: 'p1',
          title: 'Existing',
          status: 'active',
          tracking_mode: 'manual',
          paths: [],
          tags: [],
          active_workers: [],
          contributors: [],
          activity_score: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }}
        availableTags={[]}
        onSuccess={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(
      screen.queryByRole('button', { name: /Import from GitHub/i }),
    ).toBeNull();
    // Markdown button still visible in edit mode (existing behavior).
    expect(
      screen.getByRole('button', { name: /Import from Markdown/i }),
    ).toBeTruthy();
  });
});

// ─── Scenario 2: clicking button mounts the sub-modal ─────────────────────

describe('ProjectForm — Phase 16 sub-modal mounting', () => {
  it('mounts ImportFromGitHubModal when Import from GitHub clicked', () => {
    renderForm({ mode: 'create' });
    // Modal mock not yet rendered (isOpen=false)
    expect(screen.queryByTestId('import-github-modal-mock')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: /Import from GitHub/i }),
    );
    expect(screen.getByTestId('import-github-modal-mock')).toBeTruthy();
    expect(modalSpy.lastProps?.isOpen).toBe(true);
  });
});

// ─── Scenario 3: successful import populates form fields ──────────────────

describe('ProjectForm — Phase 16 onImport callback populates form fields', () => {
  it('fills title, paths, and tracking mode from parsed payload', () => {
    renderForm({ mode: 'create' });
    fireEvent.click(
      screen.getByRole('button', { name: /Import from GitHub/i }),
    );
    fireEvent.click(screen.getByTestId('modal-mock-fire-import'));

    // Modal auto-closes after import callback fires (form sets
    // showImportFromGitHub=false).
    expect(screen.queryByTestId('import-github-modal-mock')).toBeNull();

    // Title populated from parsed.title.
    const titleInput = screen.getByPlaceholderText(
      /Project title/i,
    ) as HTMLInputElement;
    expect(titleInput.value).toBe('widgets');

    // Description populated.
    const descInput = screen.getByPlaceholderText(
      /Optional description/i,
    ) as HTMLTextAreaElement;
    expect(descInput.value).toBe('a widget factory');

    // Paths populated from parsed.paths (mapped to path-strings).
    const pathInputs = screen.getAllByPlaceholderText(
      /\/path\/to\/project/i,
    ) as HTMLInputElement[];
    expect(pathInputs.length).toBe(2);
    expect(pathInputs[0].value).toBe('notes/');
    expect(pathInputs[1].value).toBe('docs/');

    // Tracking mode = manual after GitHub import (D-05).
    const manualBtn = screen.getByRole('button', { name: /^Manual$/i });
    expect(manualBtn.className).toMatch(/bg-\[#EFECE7\]/);
  });
});

// ─── Scenario 4 & 5: submit with importMeta posts to /api/projects/import + 201 redirects ─

describe('ProjectForm — Phase 16 submit routing to /api/projects/import', () => {
  it('POSTs to /api/projects/import with _import_meta after a successful import', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(201, {
        project_id: 'abc123',
        redirect_to: '/projects/abc123',
      }),
    );
    renderForm({ mode: 'create' });

    // Fire the import flow.
    fireEvent.click(
      screen.getByRole('button', { name: /Import from GitHub/i }),
    );
    fireEvent.click(screen.getByTestId('modal-mock-fire-import'));

    // Submit the form.
    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));

    await waitFor(() => {
      expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
    });
    const [calledUrl, calledInit] = (
      global.fetch as ReturnType<typeof vi.fn>
    ).mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe('/api/projects/import');
    expect(calledInit.method).toBe('POST');

    const body = JSON.parse(String(calledInit.body)) as Record<string, unknown>;
    expect(body.url).toBe('https://github.com/acme/widgets');
    expect(body.classification).toBe('outreach');
    expect(body.title).toBe('widgets');
    expect(body.tracking_mode).toBe('manual');

    // _import_meta nested object with all 6 expected keys.
    const meta = body._import_meta as Record<string, unknown>;
    expect(meta.owner).toBe('acme');
    expect(meta.name).toBe('widgets');
    expect(meta.default_branch).toBe('main');
    expect(meta.yml_exists).toBe(false);
    expect(meta.yml_was_malformed).toBe(false);
    expect(Array.isArray(meta.detected_sections)).toBe(true);

    // 201 → redirect.
    await waitFor(() => {
      expect(routerPush).toHaveBeenCalledWith('/projects/abc123');
    });
  });

  // v2.0.5 P5 regression: the GitHub-import submit branch used to OMIT the
  // changelog-versioning fields, so imported projects silently fell back to the
  // schema default. Assert they now ride along the /api/projects/import body.
  it('includes changelog_mode/cadence/label in the /api/projects/import body (v2.0.5 P5)', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(201, {
        project_id: 'climport',
        redirect_to: '/projects/climport',
      }),
    );
    renderForm({ mode: 'create' });

    // Drive the import (populates title/paths/tracking_mode); the changelog
    // controls remain editable on the form, so set non-default values to prove
    // they are wired into the import body (not just coincidental defaults).
    fireEvent.click(
      screen.getByRole('button', { name: /Import from GitHub/i }),
    );
    fireEvent.click(screen.getByTestId('modal-mock-fire-import'));
    fireEvent.change(screen.getByLabelText(/Cadence/i), {
      target: { value: '30' },
    });
    fireEvent.change(screen.getByLabelText(/Label/i), {
      target: { value: 'mvp' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));

    await waitFor(() => {
      expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
    });
    const [calledUrl, calledInit] = (
      global.fetch as ReturnType<typeof vi.fn>
    ).mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe('/api/projects/import');
    const body = JSON.parse(String(calledInit.body)) as Record<string, unknown>;
    expect(body.changelog_mode).toBe('date');
    expect(body.changelog_cadence_days).toBe(30);
    expect(body.changelog_label).toBe('mvp');
  });
});

// ─── Scenario 6: 409 already_linked navigates to existing project ─────────

describe('ProjectForm — Phase 16 409 already_linked navigates to existing project', () => {
  it('routes to /projects/{existing_id} on 409 race-condition response', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(409, {
        project_id: 'existing456',
        project_title: 'Other Project',
      }),
    );
    renderForm({ mode: 'create' });
    fireEvent.click(
      screen.getByRole('button', { name: /Import from GitHub/i }),
    );
    fireEvent.click(screen.getByTestId('modal-mock-fire-import'));
    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));

    await waitFor(() => {
      expect(routerPush).toHaveBeenCalledWith('/projects/existing456');
    });
  });
});

// ─── Scenario 7: submit error surfaces to UI ──────────────────────────────

describe('ProjectForm — Phase 16 error response surfaces to UI', () => {
  it('shows error text when /api/projects/import returns 5xx', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(500, {
        error: 'yml_write_failed',
        detail: 'rate limit',
      }),
    );
    renderForm({ mode: 'create' });
    fireEvent.click(
      screen.getByRole('button', { name: /Import from GitHub/i }),
    );
    fireEvent.click(screen.getByTestId('modal-mock-fire-import'));
    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));

    // Error surfaces via the existing titleError display: one sentence for
    // the code (lib/import-error.ts), never the code or the developer detail.
    await waitFor(() => {
      const errText = screen.getByText('Import failed. TeamSync could not add .team-sync.yml to the repository. Try again.');
      expect(errText.textContent).not.toMatch(/yml_write_failed|rate limit/);
    });
    // No router navigation occurred on error.
    expect(routerPush).not.toHaveBeenCalled();
  });
});

// ─── Scenario 8: closing sub-modal without import keeps standard create path ─

describe('ProjectForm — Phase 16 modal-cancel keeps standard create endpoint', () => {
  it('POSTs to /api/projects (NOT /api/projects/import) after modal-close-without-import', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(200, {
        project: {
          _id: 'std1',
          title: 'Manual',
          status: 'active',
          tracking_mode: 'manual',
          paths: [],
          tags: [],
          active_workers: [],
          contributors: [],
          activity_score: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      }),
    );
    renderForm({ mode: 'create' });

    // Open then cancel the modal — onImport is never fired so importMeta
    // stays null, which keeps the form on the standard create path.
    fireEvent.click(
      screen.getByRole('button', { name: /Import from GitHub/i }),
    );
    fireEvent.click(screen.getByTestId('modal-mock-cancel'));
    expect(screen.queryByTestId('import-github-modal-mock')).toBeNull();

    // Manually fill title so submit gates pass (D-05 doesn't apply — no
    // import happened, so no fields were auto-filled).
    fireEvent.change(screen.getByPlaceholderText(/Project title/i), {
      target: { value: 'Manual Project' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));

    await waitFor(() => {
      expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
    });
    const [calledUrl] = (
      global.fetch as ReturnType<typeof vi.fn>
    ).mock.calls[0] as [string, RequestInit];
    // Standard endpoint — NOT the import endpoint.
    expect(calledUrl).toBe('/api/projects');
    expect(calledUrl).not.toBe('/api/projects/import');
  });
});

// ─── Scenario 9: markdown import path unchanged ──────────────────────────

describe('ProjectForm — Phase 16 markdown import regression', () => {
  it('markdown import → POST /api/projects (standard endpoint), NOT /api/projects/import', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(200, {
        project: {
          _id: 'md1',
          title: 'Imported from Markdown',
          status: 'active',
          tracking_mode: 'manual',
          paths: [],
          tags: [],
          active_workers: [],
          contributors: [],
          activity_score: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      }),
    );
    renderForm({ mode: 'create' });

    // Drive a markdown import via the hidden file input + the same
    // applyParsedFields path the existing markdown button uses. We bypass
    // the conflict-warning dialog because the form isn't dirty yet.
    const file = new File(
      [
        '# Imported Title\n\n## Description\nFrom markdown\n\n## Paths\n/tmp/x\n',
      ],
      'imp.md',
      { type: 'text/markdown' },
    );
    const fileInput = document.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    // FileReader in jsdom is async — wrap in act + wait for the title
    // input to reflect the imported value.
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [file] } });
    });
    await waitFor(() => {
      const titleInput = screen.getByPlaceholderText(
        /Project title/i,
      ) as HTMLInputElement;
      expect(titleInput.value).toBe('Imported Title');
    });

    // Submit the form.
    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));
    await waitFor(() => {
      expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
    });
    const [calledUrl, calledInit] = (
      global.fetch as ReturnType<typeof vi.fn>
    ).mock.calls[0] as [string, RequestInit];
    // Hit the standard endpoint — importMeta is null on the markdown path.
    expect(calledUrl).toBe('/api/projects');
    const body = JSON.parse(String(calledInit.body)) as Record<string, unknown>;
    // No _import_meta in body on the markdown path.
    expect(body._import_meta).toBeUndefined();
  });
});

// ─── E-14 lean-payload follow-up: edit + markdown-import re-fetch guard ────
//
// The /projects LIST + poll payloads no longer ship `todos`, so an edit opened
// from the list carries a `project` prop WITHOUT todos. A markdown import must
// still MERGE onto the existing tasks, so the form re-fetches the full project
// before PUTting. These tests pin: (1) the re-fetch merges existing+imported,
// (2) a re-fetch failure ABORTS the import (never clobbers), (3) the detail-page
// path (prop already has todos) skips the re-fetch.

describe('ProjectForm — E-14 edit+import re-fetch guard (lean list payload)', () => {
  const editProject = {
    _id: 'edit1',
    title: 'Existing',
    description: '',
    status: 'active',
    tracking_mode: 'manual',
    paths: [],
    tags: [],
    active_workers: [],
    contributors: [],
    activity_score: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    // NOTE: no `todos` — mirrors the lean /projects list item.
  };

  // A markdown file whose body yields one imported todo group ("Tasks").
  const importFile = () =>
    new File(
      ['# Existing\n\n## Tasks\n- [ ] Imported A\n- [ ] Imported B\n'],
      'import.md',
      { type: 'text/markdown' },
    );

  function existingTodo(text: string) {
    return {
      _id: `id-${text}`,
      text,
      completed: false,
      completed_at: null,
      created_at: new Date().toISOString(),
      subtodos: [],
      children: [],
    };
  }

  async function driveEditImport(project: unknown) {
    render(
      <ProjectForm
        mode="edit"
        project={project as never}
        availableTags={[]}
        onSuccess={vi.fn()}
        onCancel={vi.fn()}
        onTodosImported={vi.fn()}
        droppedFile={importFile()}
        onDropHandled={vi.fn()}
      />,
    );
    // droppedFile in edit mode surfaces the "Import from Markdown" confirm with
    // the pending file; confirming runs handleFile → parses the markdown.
    const confirmBtn = await screen.findByRole('button', { name: 'Import' });
    await act(async () => {
      fireEvent.click(confirmBtn);
    });
    // Wait until the parse marks the form dirty (Save enabled) — proves the
    // markdown import populated pendingTodoGroups.
    await waitFor(() => {
      const save = screen.getByRole('button', {
        name: /Save changes/i,
      }) as HTMLButtonElement;
      expect(save.disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/i }));
  }

  it('re-fetches the full project and PUTs existing + imported todos (merge, not clobber)', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>;
    fetchMock
      .mockResolvedValueOnce(mockResponse(200, { project: { ...editProject } })) // 1) PATCH edit
      .mockResolvedValueOnce(
        mockResponse(200, { project: { todos: [existingTodo('Pre-existing')] } }), // 2) GET guard
      )
      .mockResolvedValueOnce(mockResponse(200, { todos: [] })); // 3) PUT merged todos

    await driveEditImport(editProject);

    await waitFor(() => {
      expect(fetchMock.mock.calls.length).toBe(3);
    });
    const urls = fetchMock.mock.calls.map((c) => c[0]);
    expect(urls[0]).toBe('/api/projects/edit1'); // PATCH
    expect(urls[1]).toBe('/api/projects/edit1'); // GET re-fetch guard
    expect(urls[2]).toBe('/api/projects/edit1/todos'); // PUT

    // The guard fetch is a plain GET (no method override).
    const guardInit = (fetchMock.mock.calls[1][1] ?? {}) as RequestInit;
    expect(guardInit.method).toBeUndefined();

    // The PUT merges the re-fetched existing todo with the imported group.
    const putInit = fetchMock.mock.calls[2][1] as RequestInit;
    expect(putInit.method).toBe('PUT');
    const putBody = JSON.parse(String(putInit.body)) as {
      todos: Array<{ text: string }>;
    };
    const texts = putBody.todos.map((t) => t.text);
    expect(texts).toContain('Pre-existing'); // existing preserved
    expect(texts).toContain('Tasks'); // imported group appended
  });

  it('aborts the import (NO todos PUT) and surfaces an error when the re-fetch fails', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>;
    fetchMock
      .mockResolvedValueOnce(mockResponse(200, { project: { ...editProject } })) // PATCH ok
      .mockResolvedValueOnce(mockResponse(500, {})); // GET guard fails

    await driveEditImport(editProject);

    await waitFor(() => {
      expect(screen.getByText(/task import was skipped/i)).toBeTruthy();
    });
    const urls = fetchMock.mock.calls.map((c) => c[0]);
    // Only PATCH + GET fired — the destructive /todos PUT never ran.
    expect(urls).toEqual(['/api/projects/edit1', '/api/projects/edit1']);
    expect(urls).not.toContain('/api/projects/edit1/todos');
  });

  it('uses the prop todos without a re-fetch when the project already carries them (detail-page path)', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>;
    fetchMock
      .mockResolvedValueOnce(mockResponse(200, { project: { ...editProject } })) // PATCH
      .mockResolvedValueOnce(mockResponse(200, { todos: [] })); // PUT (no GET guard)

    await driveEditImport({ ...editProject, todos: [existingTodo('Prop task')] });

    await waitFor(() => {
      expect(fetchMock.mock.calls.length).toBe(2);
    });
    const urls = fetchMock.mock.calls.map((c) => c[0]);
    // PATCH then PUT — the re-fetch guard is skipped (prop already has todos).
    expect(urls).toEqual(['/api/projects/edit1', '/api/projects/edit1/todos']);
    const putBody = JSON.parse(
      String((fetchMock.mock.calls[1][1] as RequestInit).body),
    ) as { todos: Array<{ text: string }> };
    expect(putBody.todos.map((t) => t.text)).toContain('Prop task');
  });
});

// ─── E-11 Phase 5 (§4.7): changelog versioning controls ───────────────────

describe('ProjectForm — E-11 changelog versioning controls', () => {
  it('renders the mode toggle, cadence (date mode default), and label inputs in create mode', () => {
    renderForm({ mode: 'create' });
    // Mode toggle: both options present; date-bucketed is the default (pressed).
    const dateBtn = screen.getByRole('button', { name: /Date-bucketed/i });
    const versionBtn = screen.getByRole('button', { name: /^Version$/i });
    expect(dateBtn.getAttribute('aria-pressed')).toBe('true');
    expect(versionBtn.getAttribute('aria-pressed')).toBe('false');
    // Cadence input is shown in date mode and wired to its label (a11y).
    const cadence = screen.getByLabelText(/Cadence/i) as HTMLInputElement;
    expect(cadence).toBeTruthy();
    expect(cadence.value).toBe('7'); // default 7 = per-week
    // Optional label input is present and empty by default.
    const label = screen.getByLabelText(/Label/i) as HTMLInputElement;
    expect(label.value).toBe('');
  });

  it('hides the cadence input when Version mode is selected', () => {
    renderForm({ mode: 'create' });
    expect(screen.getByLabelText(/Cadence/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Version$/i }));
    // Cadence is only meaningful in date mode → removed from the DOM.
    expect(screen.queryByLabelText(/Cadence/i)).toBeNull();
    expect(
      screen.getByRole('button', { name: /^Version$/i }).getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('hides the optional label input when Version mode is selected', () => {
    renderForm({ mode: 'create' });
    // Date-bucketed is the default → label shown.
    expect(screen.getByLabelText(/Label/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Version$/i }));
    // The label is date-only (appended to date buckets) → removed from the DOM.
    expect(screen.queryByLabelText(/Label/i)).toBeNull();
    // Switching back to Date-bucketed restores it.
    fireEvent.click(screen.getByRole('button', { name: /Date-bucketed/i }));
    expect(screen.getByLabelText(/Label/i)).toBeTruthy();
  });

  it('shows a validation error for an empty cadence and blocks submit', async () => {
    // The number input carries min={1} step={1}, so the browser's own
    // constraint validation blocks a submit with an out-of-range value (0/-1)
    // or a step mismatch (2.5) before handleSubmit runs. An EMPTY value passes
    // native validation (the field isn't `required`), so it reaches the JS
    // backstop — which rejects it as "not a positive whole number".
    renderForm({ mode: 'create' });
    fireEvent.change(screen.getByPlaceholderText(/Project title/i), {
      target: { value: 'Cadence Test' },
    });
    const cadence = screen.getByLabelText(/Cadence/i) as HTMLInputElement;
    fireEvent.change(cadence, { target: { value: '' } });
    expect(cadence.value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));
    await waitFor(() => {
      expect(screen.getByText(/positive whole number of days/i)).toBeTruthy();
    });
    // Invalid cadence blocks the request — no fetch fired.
    expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0);
  });

  it('includes changelog fields in the create POST body', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(201, {
        project: {
          _id: 'cl1',
          title: 'Changelog Create',
          status: 'active',
          tracking_mode: 'manual',
          paths: [],
          tags: [],
          active_workers: [],
          contributors: [],
          activity_score: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      }),
    );
    renderForm({ mode: 'create' });
    fireEvent.change(screen.getByPlaceholderText(/Project title/i), {
      target: { value: 'Changelog Create' },
    });
    fireEvent.change(screen.getByLabelText(/Cadence/i), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText(/Label/i), { target: { value: 'mvp' } });
    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));

    await waitFor(() => {
      expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
    });
    const [calledUrl, calledInit] = (
      global.fetch as ReturnType<typeof vi.fn>
    ).mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe('/api/projects');
    const body = JSON.parse(String(calledInit.body)) as Record<string, unknown>;
    expect(body.changelog_mode).toBe('date');
    expect(body.changelog_cadence_days).toBe(30);
    expect(body.changelog_label).toBe('mvp');
  });

  it('prefills existing changelog settings in edit mode and PATCHes updates', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(200, {
        project: {
          _id: 'edit-cl',
          title: 'Existing',
          status: 'active',
          tracking_mode: 'manual',
          paths: [],
          tags: [],
          active_workers: [],
          contributors: [],
          activity_score: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      }),
    );
    render(
      <ProjectForm
        mode="edit"
        project={{
          _id: 'edit-cl',
          title: 'Existing',
          status: 'active',
          tracking_mode: 'manual',
          paths: [],
          tags: [],
          active_workers: [],
          contributors: [],
          activity_score: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          changelog_mode: 'version',
          changelog_cadence_days: 14,
          changelog_label: 'rc',
        } as never}
        availableTags={[]}
        onSuccess={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    // Version mode is pre-selected → cadence AND label inputs hidden (both are
    // date-only; the label is appended to date buckets).
    expect(
      screen.getByRole('button', { name: /^Version$/i }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(screen.queryByLabelText(/Cadence/i)).toBeNull();
    expect(screen.queryByLabelText(/Label/i)).toBeNull();

    // Switching to date mode marks the form dirty (enables Save) and reveals the
    // cadence + label inputs pre-filled with the persisted 14 / 'rc'.
    fireEvent.click(screen.getByRole('button', { name: /Date-bucketed/i }));
    const cadence = screen.getByLabelText(/Cadence/i) as HTMLInputElement;
    expect(cadence.value).toBe('14');
    expect((screen.getByLabelText(/Label/i) as HTMLInputElement).value).toBe('rc');

    const save = screen.getByRole('button', { name: /Save changes/i }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    fireEvent.click(save);

    await waitFor(() => {
      expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
    });
    const [calledUrl, calledInit] = (
      global.fetch as ReturnType<typeof vi.fn>
    ).mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe('/api/projects/edit-cl');
    expect(calledInit.method).toBe('PATCH');
    const body = JSON.parse(String(calledInit.body)) as Record<string, unknown>;
    expect(body.changelog_mode).toBe('date');
    expect(body.changelog_cadence_days).toBe(14);
    expect(body.changelog_label).toBe('rc');
  });
});

// ─── Tracked folders off (no TRACKED_PATHS_ROOT on the server) ────────────

describe('ProjectForm — Paths when tracked folders are off', () => {
  it('shows a note instead of the Paths inputs', () => {
    render(<ProjectForm mode="create" availableTags={[]} onSuccess={vi.fn()} onCancel={vi.fn()} trackedPathsEnabled={false} />);
    expect(screen.queryByPlaceholderText('/path/to/project')).toBeNull();
    expect(screen.getByText(/Tracked folders are switched off on this server, so paths cannot be added\./)).toBeTruthy();
  });

  it('still offers the Paths inputs when tracked folders are on', () => {
    render(<ProjectForm mode="create" availableTags={[]} onSuccess={vi.fn()} onCancel={vi.fn()} trackedPathsEnabled />);
    expect(screen.getByPlaceholderText('/path/to/project')).toBeTruthy();
  });

  // Text pass group 10, Q13: the Auto and Hybrid descriptions change only when tracked folders are off.
  const MANUAL_TEXT = 'Activity is logged manually. Use the "working on today" toggle to mark this project as active.';
  const TRACKING_TEXTS = {
    off: {
      Auto: 'Activity comes from tracked folders, which are switched off on this server, so this project will not update on its own.',
      Hybrid: 'Combines tracked folders with manual updates. Tracked folders are switched off on this server, so only manual updates count.',
      Manual: MANUAL_TEXT,
    },
    on: {
      Auto: "Activity is tracked automatically via file paths. Changes to watched directories update the project's last-active time.",
      Hybrid: 'Combines automatic path tracking with manual overrides. Either method can mark the project as active.',
      Manual: MANUAL_TEXT,
    },
  } as const;

  it.each([
    ['off', false],
    ['on', true],
  ] as const)('describes each tracking mode for tracked folders %s', (state, enabled) => {
    render(<ProjectForm mode="create" availableTags={[]} onSuccess={vi.fn()} onCancel={vi.fn()} trackedPathsEnabled={enabled} />);
    for (const mode of ['Auto', 'Hybrid', 'Manual'] as const) {
      fireEvent.click(screen.getByRole('button', { name: mode }));
      expect(screen.getByText(TRACKING_TEXTS[state][mode])).toBeTruthy();
    }
  });

  it('a markdown import skips its "## Paths" section and says so, so the save does not fail', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(201, {
        project: {
          _id: 'md2', title: 'Imported Title', status: 'active', tracking_mode: 'manual', paths: [], tags: [],
          active_workers: [], contributors: [], activity_score: 0,
          created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
        },
      }),
    );
    render(<ProjectForm mode="create" availableTags={[]} onSuccess={vi.fn()} onCancel={vi.fn()} trackedPathsEnabled={false} />);
    const file = new File(['# Imported Title\n\n## Paths\n/srv/checkouts/x\n'], 'imp.md', { type: 'text/markdown' });
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [file] } });
    });
    await waitFor(() => {
      expect((screen.getByPlaceholderText(/Project title/i) as HTMLInputElement).value).toBe('Imported Title');
    });
    expect(screen.getByText(/they were skipped/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));
    await waitFor(() => {
      expect((global.fetch as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
    });
    const [, init] = (global.fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as { paths: unknown[]; tracking_mode: string };
    expect(body.paths).toEqual([]);
    expect(body.tracking_mode).not.toBe('auto');
  });
});

describe('ProjectForm — the demo copy', () => {
  it('leaves out the add-me hint about migrating to GitHub, which the demo does not offer', () => {
    renderForm({ mode: 'create' });
    expect(screen.queryByText(/moving the project to GitHub/i)).not.toBeNull();
    cleanup();
    document.documentElement.dataset.demo = '1';
    try {
      renderForm({ mode: 'create' });
      expect(screen.getByText(/Add me as a contributor/i)).toBeTruthy();
      expect(screen.queryByText(/moving the project to GitHub/i)).toBeNull();
    } finally {
      delete document.documentElement.dataset.demo;
    }
  });
});
