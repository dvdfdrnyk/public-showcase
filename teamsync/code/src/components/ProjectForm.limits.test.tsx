// @vitest-environment jsdom
/**
 * The project form's fields take their limits from lib/limits.ts, and what a
 * `.md` or GitHub import sets from code (which skips maxLength) is held to the
 * same limits: a file too large is not read, an over-long body is refused at
 * Save with the template message, tags are cut to 40 characters and 20 tags.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import ProjectForm, { IMPORT_FILE_TOO_LARGE } from './ProjectForm';
import { BYTES, TEXT } from '@/lib/limits';
import TagCombobox, { TAGS_FULL_MESSAGE } from './TagCombobox';
import type { ImportParsedFields, ImportMeta } from './ImportFromGitHubModal';

const githubTags: { slug: string; label: string }[] = [];

vi.mock('./ImportFromGitHubModal', () => ({
  default: function ImportFromGitHubModalMock(props: {
    isOpen: boolean;
    onImport: (parsed: ImportParsedFields, meta: ImportMeta) => void;
  }) {
    if (!props.isOpen) return null;
    return (
      <button
        type="button"
        data-testid="modal-mock-fire-import"
        onClick={() =>
          props.onImport(
            { title: 'widgets', description: '', paths: [], tags: githubTags, classification: 'coding', tracking_mode: 'manual' },
            {
              url: 'https://github.com/acme/widgets',
              owner: 'acme',
              name: 'widgets',
              default_branch: 'main',
              yml_exists: true,
              yml_was_malformed: false,
              detected_sections: [],
              classification: 'coding',
            },
          )
        }
      >
        fire-import
      </button>
    );
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn() }),
}));

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ project: { _id: 'p1', title: 'x', tags: [] } }) }));
  global.fetch = fetchMock as unknown as typeof fetch;
  githubTags.length = 0;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderForm() {
  return render(<ProjectForm mode="create" availableTags={[]} onSuccess={vi.fn()} onCancel={vi.fn()} />);
}

const byId = (id: string) => document.getElementById(id) as HTMLInputElement;
const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;

async function importMarkdown(text: string, size?: number) {
  const file = new File([text], 'p.md', { type: 'text/markdown' });
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
  await act(async () => {
    fireEvent.change(fileInput(), { target: { files: [file] } });
  });
}

describe('ProjectForm field limits', () => {
  it('title 120, description 5,000, body 20,000, path TEXT.trackedPath, changelog label 40, tag 40', () => {
    renderForm();
    expect(byId('proj-title').maxLength).toBe(120);
    expect((byId('proj-desc') as unknown as HTMLTextAreaElement).maxLength).toBe(5000);
    expect((byId('proj-body') as unknown as HTMLTextAreaElement).maxLength).toBe(20000);
    expect((screen.getByPlaceholderText('/path/to/project') as HTMLInputElement).maxLength).toBe(TEXT.trackedPath);
    expect(byId('proj-changelog-label').maxLength).toBe(40);
    expect((screen.getByPlaceholderText('Add tags...') as HTMLInputElement).maxLength).toBe(40);
  });

  it('changelog cadence: whole days from 1 to 365', () => {
    renderForm();
    const cadence = byId('proj-changelog-cadence');
    expect([cadence.min, cadence.max, cadence.step]).toEqual(['1', '365', '1']);
  });

  it('the .md import takes .md files', () => {
    renderForm();
    expect(fileInput().accept).toBe('.md,text/markdown');
  });

  it('a cadence over 365 is refused by the field itself (as 0 already was) and nothing is sent', async () => {
    renderForm();
    fireEvent.change(byId('proj-title'), { target: { value: 'A project' } });
    fireEvent.change(byId('proj-changelog-cadence'), { target: { value: '366' } });
    expect(byId('proj-changelog-cadence').validity.rangeOverflow).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a title over 120 (set from an import) is refused with the template message', async () => {
    renderForm();
    await importMarkdown(`# ${'T'.repeat(121)}\n`);
    await waitFor(() => expect(byId('proj-title').value).toHaveLength(121));
    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));
    expect(await screen.findByText('Title must be 120 characters or fewer.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('ProjectForm .md import', () => {
  it('a file over BYTES.projectImportFile is not read: "Choose a .md file under 1 MB."', async () => {
    expect(IMPORT_FILE_TOO_LARGE).toBe(`Choose a .md file under ${BYTES.projectImportFile / 1_000_000} MB.`);
    expect(IMPORT_FILE_TOO_LARGE).toBe('Choose a .md file under 1 MB.');
    renderForm();
    await importMarkdown('# Too big\n', BYTES.projectImportFile + 1);
    expect(await screen.findByText(IMPORT_FILE_TOO_LARGE)).toBeTruthy();
    expect(byId('proj-title').value).toBe('');
  });

  it('a file over 1 MB dropped onto the modal is refused the same way', async () => {
    const onDropHandled = vi.fn();
    const big = new File(['# Dropped\n'], 'd.md', { type: 'text/markdown' });
    Object.defineProperty(big, 'size', { value: BYTES.projectImportFile + 1 });
    render(
      <ProjectForm
        mode="create"
        availableTags={[]}
        onSuccess={vi.fn()}
        onCancel={vi.fn()}
        droppedFile={big}
        onDropHandled={onDropHandled}
      />,
    );
    expect(await screen.findByText(IMPORT_FILE_TOO_LARGE)).toBeTruthy();
    expect(onDropHandled).toHaveBeenCalled();
    expect(byId('proj-title').value).toBe('');
  });

  it('a file of exactly 1 MB is read', async () => {
    renderForm();
    await importMarkdown('# Fits\n', BYTES.projectImportFile);
    await waitFor(() => expect(byId('proj-title').value).toBe('Fits'));
    expect(screen.queryByText(IMPORT_FILE_TOO_LARGE)).toBeNull();
  });

  it('an imported body over 20,000 characters is refused at Save, under Body', async () => {
    renderForm();
    await importMarkdown(`# Long\n\n## Body\n${'b'.repeat(20_001)}\n`);
    await waitFor(() => expect(byId('proj-title').value).toBe('Long'));
    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));
    expect(await screen.findByText('Body must be 20,000 characters or fewer.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('imported tags are cut to 40 characters, one per slug, at most 20', async () => {
    renderForm();
    const tags = [`${'x'.repeat(45)}`, 'dup', 'Dup', ...Array.from({ length: 25 }, (_, i) => `tag${i}`)];
    await importMarkdown(`# Tagged\n\n## Tags\n${tags.map((t) => `- ${t}`).join('\n')}\n`);
    await waitFor(() => expect(byId('proj-title').value).toBe('Tagged'));
    const chips = screen.getAllByRole('button', { name: /^Remove tag / });
    expect(chips).toHaveLength(20);
    expect(chips[0].getAttribute('aria-label')).toBe(`Remove tag ${'x'.repeat(40)}`);
    expect(screen.getAllByRole('button', { name: /^Remove tag dup$/i })).toHaveLength(1);
  });

  it('GitHub-import tags are held to the same limits', async () => {
    githubTags.push(...Array.from({ length: 30 }, (_, i) => ({ slug: `t${i}`, label: `t${i}` })));
    renderForm();
    fireEvent.click(screen.getByRole('button', { name: /Import from GitHub/i }));
    fireEvent.click(screen.getByTestId('modal-mock-fire-import'));
    expect(screen.getAllByRole('button', { name: /^Remove tag / })).toHaveLength(20);
  });
});

describe('TagCombobox', () => {
  const twenty = Array.from({ length: 20 }, (_, i) => ({ slug: `t${i}`, label: `t${i}` }));

  it('with 20 tags, offers no more and says why', () => {
    const onAdd = vi.fn();
    render(<TagCombobox availableTags={[{ slug: 'other', label: 'other' }]} selectedTags={twenty} onAdd={onAdd} onRemove={vi.fn()} />);
    const input = screen.getByPlaceholderText('Add tags...');
    fireEvent.change(input, { target: { value: 'new' } });
    expect(screen.getByText(TAGS_FULL_MESSAGE)).toBeTruthy();
    expect(TAGS_FULL_MESSAGE).toBe('A project can have at most 20 tags.');
    expect(screen.queryByText(/Create 'new' tag/)).toBeNull();
    expect(screen.queryByText('other')).toBeNull();
  });

  it('under 20 tags, offers existing tags and Create as before', () => {
    render(<TagCombobox availableTags={[{ slug: 'other', label: 'other' }]} selectedTags={twenty.slice(0, 19)} onAdd={vi.fn()} onRemove={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText('Add tags...'), { target: { value: 'new' } });
    expect(screen.getByText("Create 'new' tag")).toBeTruthy();
    expect(screen.queryByText(TAGS_FULL_MESSAGE)).toBeNull();
  });
});

describe('ProjectForm: a refused save never shows a code or developer text', () => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  async function save(status: number, body: unknown) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(json(status, body));
    renderForm();
    fireEvent.change(byId('proj-title'), { target: { value: 'A project' } });
    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  }

  it.each([
    [400, { error: 'status must be active, paused or archived' }, 'This project could not be saved. Check the form and try again.'],
    [400, { error: 'invalid_body' }, 'This project could not be saved. Check the form and try again.'],
    [500, { error: 'db_write_failed' }, 'Something went wrong. Try again.'],
    [429, { error: 'rate_limited' }, 'Too many saves in a short time. Try again in a minute.'],
    [400, { error: 'Title must be 120 characters or fewer.' }, 'Title must be 120 characters or fewer.'],
  ])('%i %j shows "%s"', async (status, body, shown) => {
    await save(status, body);
    expect(await screen.findByText(shown)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/must be active|invalid_body|db_write_failed|rate_limited/);
  });

  it('a GitHub import refused with an unknown code shows "Import failed. Try again."', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(json(500, { error: 'weird_internal_code', detail: 'stack at line 3' }));
    renderForm();
    fireEvent.click(screen.getByRole('button', { name: /Import from GitHub/i }));
    fireEvent.click(screen.getByTestId('modal-mock-fire-import'));
    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));
    expect(await screen.findByText('Import failed. Try again.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/weird_internal_code|stack at line/);
  });

  it('a GitHub import refused for push access keeps its plain-sentence detail', async () => {
    fetchMock.mockResolvedValueOnce(
      json(403, { error: 'no_push_access', detail: 'You need write access to this repository to import it.' }),
    );
    renderForm();
    fireEvent.click(screen.getByRole('button', { name: /Import from GitHub/i }));
    fireEvent.click(screen.getByTestId('modal-mock-fire-import'));
    fireEvent.click(screen.getByRole('button', { name: /Create project/i }));
    expect(await screen.findByText('Import failed. You need write access to this repository to import it.')).toBeTruthy();
  });
});
