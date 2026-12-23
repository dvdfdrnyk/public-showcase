// @vitest-environment jsdom
/**
 * Tests for ImportFromGitHubModal.tsx (Plan 16-03 Task 2).
 *
 * Verifies the 5-state machine (D-20 + D-04 collapsed review):
 *   - 'url'           — initial; probe-error display; transitions on response
 *   - 'install-gate'  — 412 app_not_installed_on_org (D-03)
 *   - 'review'        — yml_status exists_valid / missing (D-06 + D-09)
 *   - 'yml-malformed' — error list + disabled primary (D-08)
 *   - 'already-linked'— banner + Open-existing replaces primary (D-07)
 *
 * Uses vi.fn() to stub global fetch (msw is not in devDependencies). Mirrors
 * the NewFileModal.test.tsx pattern — jsdom env directive, fireEvent for
 * interactions, vi.fn() spies for callbacks.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import ImportFromGitHubModal, { parseRepoUrl } from './ImportFromGitHubModal';
import type { ProbeResponse } from './ImportFromGitHubModal';
import { DISCARD_CLOSE_MESSAGE } from './ConfirmDialog';
import { expectAsksBeforeDiscarding, expectClosesAtOnce } from '@/test-utils/discard-guard';

/**
 * Build a `Response`-shaped object that the modal's `await res.json()` +
 * status checks can read against without pulling in undici / node-fetch.
 */
function mockResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

const baselineProbe: ProbeResponse = {
  owner: 'acme',
  name: 'widgets',
  default_branch: 'main',
  app_installed: true,
  access: true,
  repo_description: 'a widget factory',
  readme_present: true,
  yml_status: 'missing',
  detected_sections: [
    { name: 'Notes', path: 'notes/', render: 'list' },
    { name: 'Docs', path: 'docs/', render: 'file_tree' },
  ],
  heuristic_classification: 'coding',
  suggested_classifications: ['coding', 'outreach'],
};

beforeEach(() => {
  // Ensure each test starts with a fresh fetch mock
  global.fetch = vi.fn() as unknown as typeof fetch;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderModal(overrides: {
  isOpen?: boolean;
  onClose?: () => void;
  onImport?: (parsed: unknown, meta: unknown) => void;
} = {}) {
  const onClose = overrides.onClose ?? vi.fn();
  const onImport = overrides.onImport ?? vi.fn();
  render(
    <ImportFromGitHubModal
      isOpen={overrides.isOpen ?? true}
      onClose={onClose}
      onImport={onImport}
    />,
  );
  return { onClose, onImport };
}

// ─── parseRepoUrl helper (sanity check the inlined lib) ──────────────────

describe('parseRepoUrl helper (inline; Plan 16-02 extracts)', () => {
  it('parses canonical https://github.com/owner/repo URLs', () => {
    expect(parseRepoUrl('https://github.com/acme/widgets')).toEqual({
      owner: 'acme',
      name: 'widgets',
    });
  });
  it('returns null for bare owner/repo (D-02)', () => {
    expect(parseRepoUrl('acme/widgets')).toBeNull();
  });
});

// ─── State 1: URL entry ──────────────────────────────────────────────────

describe('ImportFromGitHubModal — initial state (url)', () => {
  it('renders the URL state with the Preview button disabled when input empty', () => {
    renderModal();
    expect(screen.getByLabelText(/GitHub repository URL/i)).toBeTruthy();
    const previewBtn = screen.getByRole('button', { name: /Preview/i }) as HTMLButtonElement;
    expect(previewBtn.disabled).toBe(true);
  });

  it('renders nothing when isOpen=false', () => {
    const { container } = render(
      <ImportFromGitHubModal isOpen={false} onClose={vi.fn()} onImport={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('shows probeError and stays in url state on invalid URL paste', async () => {
    renderModal();
    const input = screen.getByLabelText(/GitHub repository URL/i);
    fireEvent.change(input, { target: { value: 'not-a-url' } });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/Enter a full GitHub URL/i);
    });
    // No fetch should have fired (regex blocked it pre-fetch)
    expect(global.fetch).not.toHaveBeenCalled();
    // Still in url state — input still visible
    expect(screen.getByLabelText(/GitHub repository URL/i)).toBeTruthy();
  });
});

// ─── State 2: install-gate (D-03) ────────────────────────────────────────

describe('ImportFromGitHubModal — install-gate state (D-03)', () => {
  it('transitions to install-gate on 412 app_not_installed_on_org', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(412, {
        error: 'app_not_installed_on_org',
        install_url:
          'https://github.com/apps/teamsync-app/installations/new',
        owner: 'acme',
      }),
    );
    renderModal();
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    await waitFor(() => {
      expect(screen.getByText(/isn't installed on/i)).toBeTruthy();
    });
    const installLink = screen.getByRole('link', {
      name: /Install on GitHub/i,
    }) as HTMLAnchorElement;
    expect(installLink.href).toContain(
      'github.com/apps/teamsync-app/installations/new',
    );
    expect(installLink.target).toBe('_blank');
    expect(installLink.rel).toContain('noopener');
    expect(installLink.rel).toContain('noreferrer');
    expect(screen.getByRole('button', { name: /Retry probe/i })).toBeTruthy();
  });
});

// ─── State 3: review (D-06 + D-09 + D-04 collapsed) ───────────────────────

describe('ImportFromGitHubModal — review state (yml_status exists_valid, D-06)', () => {
  it('transitions to review with ClassificationPicker in readonly mode', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(200, {
        ...baselineProbe,
        yml_status: 'exists_valid',
        yml_classification: 'data-team',
        yml_sections: [
          { name: 'Contacts', path: 'contacts/', render: 'grid' },
        ],
        detected_sections: undefined,
      }),
    );
    renderModal();
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    await waitFor(() => {
      expect(screen.getByText(/Custom yml found/i)).toBeTruthy();
    });
    // Readonly mode: "(from .team-sync.yml)" annotation present, NO input
    expect(screen.getByText(/from \.team-sync\.yml/i)).toBeTruthy();
    expect(screen.queryByLabelText(/^Classification$/i)).toBeNull();
    // Section preview from yml_sections
    expect(screen.getByText(/Contacts/)).toBeTruthy();
    // Primary action visible
    expect(screen.getByRole('button', { name: /Import as Project/i })).toBeTruthy();
  });
});

describe('ImportFromGitHubModal — review state (yml_status missing, D-09)', () => {
  it('transitions to review with editable ClassificationPicker + heuristic default', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(200, {
        ...baselineProbe,
        yml_status: 'missing',
        heuristic_classification: 'outreach',
      }),
    );
    renderModal();
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    await waitFor(() => {
      expect(screen.getByText(/No .* will be created/i)).toBeTruthy();
    });
    // Editable input visible, pre-populated with heuristic value
    const picker = screen.getByLabelText(/^Classification$/i) as HTMLInputElement;
    expect(picker.value).toBe('outreach');
    // detected_sections rendered
    expect(screen.getByText(/Notes/)).toBeTruthy();
    expect(screen.getByText(/Docs/)).toBeTruthy();
  });
});

// ─── State 4: yml-malformed (D-08) ────────────────────────────────────────

describe('ImportFromGitHubModal — yml-malformed state (D-08)', () => {
  it('transitions to yml-malformed with error list + disabled primary action', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(200, {
        ...baselineProbe,
        yml_status: 'exists_malformed',
        // What the route sends: codes, variants and values. A stray `message`
        // (an older server) must still never render.
        yml_errors: [
          { severity: 'error', code: 'missing_schema_version', message: 'schema_version key is required' },
          { severity: 'error', code: 'unknown_top_level_key', subject: 'foo', message: 'Unknown top-level key: foo' },
        ],
        detected_sections: undefined,
      }),
    );
    renderModal();
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    await waitFor(() => {
      expect(screen.getByText(/Cannot import/i)).toBeTruthy();
    });
    // The heading keeps its colon, followed by one approved sentence per
    // problem (David, 2026-12-21), then the existing instruction.
    const heading = screen.getByText(/Cannot import/i);
    expect(heading.textContent).toBe('Cannot import — .team-sync.yml has errors:');
    const list = screen.getByTestId('yml-problems');
    expect([...list.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'The file needs a schema_version line. Add schema_version: 2.',
      "TeamSync doesn't know the setting foo. Remove it or check its spelling.",
    ]);
    expect(heading.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const fix = screen.getByText(/Fix the yml in the repo/);
    expect(list.compareDocumentPosition(fix) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Never the validator's messages or codes.
    expect(screen.queryByText(/schema_version key is required/)).toBeNull();
    expect(screen.queryByText(/Unknown top-level key/)).toBeNull();
    expect(screen.queryByText(/missing_schema_version/)).toBeNull();
    expect(screen.queryByText(/unknown_top_level_key/)).toBeNull();
    // Primary action disabled
    const primaryBtn = screen.getByRole('button', {
      name: /Import as Project/i,
    }) as HTMLButtonElement;
    expect(primaryBtn.disabled).toBe(true);
    // Retry probe present
    expect(screen.getByRole('button', { name: /Retry probe/i })).toBeTruthy();
  });
});

// ─── Reopening starts over (v2.0.10) ──────────────────────────────────────

describe('ImportFromGitHubModal — reopening', () => {
  it('keeps its step while it closes, and starts at step 1 in the render that opens it again', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(200, {
        ...baselineProbe,
        yml_status: 'exists_valid',
        yml_classification: 'coding',
        already_linked_to_project_id: '650abc1234567890abcdef00',
        already_linked_project_title: 'Original Project',
      }),
    );
    const props = { onClose: vi.fn(), onImport: vi.fn() };
    const view = render(<ImportFromGitHubModal isOpen {...props} />);
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    await waitFor(() => expect(screen.getByText(/already imported/i)).toBeTruthy());

    // Kept mounted by its caller while closed: the step stays as it was.
    view.rerender(<ImportFromGitHubModal isOpen={false} {...props} />);
    view.rerender(<ImportFromGitHubModal isOpen {...props} />);
    expect(screen.queryByText(/already imported/i)).toBeNull();
    expect((screen.getByLabelText(/GitHub repository URL/i) as HTMLInputElement).value).toBe('');
  });
});

// ─── State 5: already-linked (D-07) ───────────────────────────────────────

describe('ImportFromGitHubModal — already-linked state (D-07)', () => {
  it('transitions to already-linked with Open existing link replacing primary', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(200, {
        ...baselineProbe,
        yml_status: 'exists_valid',
        yml_classification: 'coding',
        already_linked_to_project_id: '650abc1234567890abcdef00',
        already_linked_project_title: 'Original Project',
      }),
    );
    renderModal();
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    await waitFor(() => {
      expect(screen.getByText(/already imported/i)).toBeTruthy();
    });
    expect(screen.getByText(/Original Project/)).toBeTruthy();
    const openLink = screen.getByRole('link', {
      name: /Open existing/i,
    }) as HTMLAnchorElement;
    expect(openLink.getAttribute('href')).toBe(
      '/projects/650abc1234567890abcdef00',
    );
    // No "Import as Project" button in this state
    expect(screen.queryByRole('button', { name: /Import as Project/i })).toBeNull();
  });

  it('archived ghost: offers Restore, PATCHes status back to active, navigates to the project', async () => {
    (global.fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(
        mockResponse(200, {
          ...baselineProbe,
          yml_status: 'exists_valid',
          yml_classification: 'coding',
          already_linked_to_project_id: '650abc1234567890abcdef00',
          already_linked_project_title: 'Ghost Project',
          already_linked_project_status: 'archived',
        }),
      )
      // The restore PATCH
      .mockResolvedValueOnce(
        mockResponse(200, {
          project: { _id: '650abc1234567890abcdef00', status: 'active' },
        }),
      );
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { ...originalLocation, pathname: '/projects/new', href: '' },
    });
    renderModal();
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    await waitFor(() => {
      expect(screen.getByTestId('already-linked-archived')).toBeTruthy();
    });
    // The archived variant explains restorability and drops the dead-end
    // "Open existing" link in favor of the Restore action.
    expect(screen.getByText(/which is archived/i)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Open existing/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Restore project/i }));
    await waitFor(() => {
      expect(window.location.href).toBe('/projects/650abc1234567890abcdef00');
    });
    const patchCall = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === 'PATCH',
    );
    expect(patchCall?.[0]).toBe('/api/projects/650abc1234567890abcdef00');
    expect(JSON.parse((patchCall?.[1] as RequestInit).body as string)).toEqual({
      status: 'active',
    });
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
  });

  it('archived ghost: failed restore surfaces an inline error and does not navigate', async () => {
    (global.fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(
        mockResponse(200, {
          ...baselineProbe,
          already_linked_to_project_id: '650abc1234567890abcdef00',
          already_linked_project_title: 'Ghost Project',
          already_linked_project_status: 'archived',
        }),
      )
      .mockResolvedValueOnce(mockResponse(500, { error: 'boom' }));
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { ...originalLocation, pathname: '/projects/new', href: '' },
    });
    renderModal();
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    await waitFor(() => {
      expect(screen.getByTestId('already-linked-archived')).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /Restore project/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('Could not restore this project. Try again.');
    });
    expect(window.location.href).toBe('');
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
  });
});

// ─── Session expired (D-17 401) ───────────────────────────────────────────

describe('ImportFromGitHubModal — session expired (D-17 401)', () => {
  it('redirects window.location on 401 session_expired', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(401, { error: 'session_expired' }),
    );
    const originalLocation = window.location;
    // Replace window.location with a writable href stub
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: {
        ...originalLocation,
        pathname: '/projects/new',
        href: '',
      },
    });
    renderModal();
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    await waitFor(() => {
      expect(window.location.href).toMatch(/^\/login\?error=session_expired/);
    });
    expect(window.location.href).toContain('return_to=');
    // Restore
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
  });
});

// ─── handleImport callback (review → onImport) ───────────────────────────

describe('ImportFromGitHubModal — onImport callback (D-05 + D-09 yml missing)', () => {
  it('clicking Import as Project calls onImport with shaped parsedFields + importMeta', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(200, {
        ...baselineProbe,
        yml_status: 'missing',
        heuristic_classification: 'coding',
      }),
    );
    const onImport = vi.fn();
    renderModal({ onImport });
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    await waitFor(() => {
      expect(screen.getByText(/No .* will be created/i)).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /Import as Project/i }));
    expect(onImport).toHaveBeenCalledTimes(1);
    const [parsedFields, importMeta] = onImport.mock.calls[0];
    // parsedFields shape (D-05)
    expect(parsedFields.title).toBe('widgets');
    expect(parsedFields.description).toBe('a widget factory');
    expect(parsedFields.classification).toBe('coding');
    expect(parsedFields.tags).toEqual([]);
    expect(parsedFields.tracking_mode).toBe('manual');
    // The repo's sections are GitHub folders, not server folders: no tracked paths.
    expect(parsedFields.paths).toEqual([]);
    // importMeta shape
    expect(importMeta.url).toBe('https://github.com/acme/widgets');
    expect(importMeta.owner).toBe('acme');
    expect(importMeta.name).toBe('widgets');
    expect(importMeta.default_branch).toBe('main');
    expect(importMeta.yml_exists).toBe(false);
    expect(importMeta.yml_was_malformed).toBe(false);
    expect(importMeta.classification).toBe('coding');
  });
});

// ─── Dirty-state guard (PATTERNS §G) ─────────────────────────────────────

describe('ImportFromGitHubModal — dirty-state guard (Escape from review)', () => {
  it('Escape from review shows DiscardConfirmDialog; confirming calls onClose', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(200, {
        ...baselineProbe,
        yml_status: 'missing',
        heuristic_classification: 'coding',
      }),
    );
    const onClose = vi.fn();
    renderModal({ onClose });
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    await waitFor(() => {
      expect(screen.getByText(/No .* will be created/i)).toBeTruthy();
    });
    // Escape should now show the discard confirm
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      // DiscardConfirmDialog title is "Discard Changes"
      expect(screen.getByText(/Discard Changes/i)).toBeTruthy();
    });
    // Confirm discard
    const discardBtn = screen.getByRole('button', { name: /Discard/i });
    fireEvent.click(discardBtn);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('ImportFromGitHubModal asks before a typed URL is discarded (A1, v2.0.11)', () => {
  const exits = () => [
    screen.getByRole('button', { name: 'Cancel' }),
    screen.getByRole('button', { name: 'Close import modal' }),
  ];

  it('empty: Escape, a backdrop click, Cancel and ✕ close it at once', () => {
    const { onClose } = renderModal();
    expectClosesAtOnce(onClose as Mock, exits);
  });

  it('with a URL typed: they ask "Discard?" with the shared text; Discard closes it', () => {
    const { onClose } = renderModal();
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByText(DISCARD_CLOSE_MESSAGE)).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expectAsksBeforeDiscarding(onClose as Mock, exits);
  });
});

// ─── Page scroll lock (v2.0.10 row 3b: the shared overlay's counted lock) ──

describe('ImportFromGitHubModal — page scroll lock (row 3b)', () => {
  it('locks the page on <html> while open, without touching body.style.overflow', () => {
    document.body.style.overflow = '';
    const { unmount } = render(
      <ImportFromGitHubModal isOpen={true} onClose={vi.fn()} onImport={vi.fn()} />,
    );
    expect(document.documentElement.hasAttribute('data-scroll-locked')).toBe(true);
    expect(document.body.style.overflow).toBe('');
    unmount();
    expect(document.documentElement.hasAttribute('data-scroll-locked')).toBe(false);
  });

  it('closing over another open overlay leaves the page locked (the 6 px shift fix)', () => {
    const parent = render(
      <ImportFromGitHubModal isOpen={true} onClose={vi.fn()} onImport={vi.fn()} />,
    );
    const nested = render(
      <ImportFromGitHubModal isOpen={true} onClose={vi.fn()} onImport={vi.fn()} />,
    );
    nested.unmount();
    expect(document.documentElement.hasAttribute('data-scroll-locked')).toBe(true);
    parent.unmount();
    expect(document.documentElement.hasAttribute('data-scroll-locked')).toBe(false);
  });

  it('its scroller contains overscroll, so the page never scrolls through it', () => {
    renderModal();
    const scroller = screen.getByTestId('overlay-scroller');
    expect(scroller.className).toContain('overscroll-contain');
    expect(screen.getByRole('dialog', { name: /Import from GitHub/i })).toBeTruthy();
  });
});

// ─── Section rendering (D-04 review screen preview) ──────────────────────

describe('ImportFromGitHubModal — section rendering uses yml_sections when yml exists', () => {
  it('renders yml_sections in the section preview (not detected_sections)', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(200, {
        ...baselineProbe,
        yml_status: 'exists_valid',
        yml_classification: 'coding',
        yml_sections: [
          { name: 'YmlSection', path: 'from-yml/', render: 'list' },
        ],
        detected_sections: [
          { name: 'DetectedSection', path: 'auto/', render: 'list' },
        ],
      }),
    );
    renderModal();
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    await waitFor(() => {
      expect(screen.getByText(/YmlSection/)).toBeTruthy();
    });
    expect(screen.queryByText(/DetectedSection/)).toBeNull();
  });
});

// ─── README placeholder (D-09b) ──────────────────────────────────────────

describe('ImportFromGitHubModal — README placeholder (D-09b)', () => {
  it('renders "No README exists for this project" when readme_present=false', async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      mockResponse(200, {
        ...baselineProbe,
        readme_present: false,
        yml_status: 'missing',
        heuristic_classification: 'coding',
      }),
    );
    renderModal();
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    await waitFor(() => {
      expect(screen.getByText(/No README exists for this project/i)).toBeTruthy();
    });
  });
});

// ─── The demo copy: its curated repos to choose from ──────────────────────

describe('ImportFromGitHubModal — demo copy (spec R2-1)', () => {
  beforeEach(() => {
    document.documentElement.dataset.demo = '1';
  });
  afterEach(() => {
    delete document.documentElement.dataset.demo;
  });

  it('lists the curated repos; choosing one runs its preview and reaches review without write access', async () => {
    const fetchMock = global.fetch as ReturnType<typeof vi.fn>;
    fetchMock.mockImplementation(async (input: unknown) =>
      String(input).endsWith('/api/github/import/catalog')
        ? mockResponse(200, {
            repos: [
              { owner: 'acme', name: 'widgets', kind: 'public', description: 'a widget factory', license: 'MIT', source_url: 'https://github.com/acme/widgets' },
            ],
          })
        : mockResponse(200, { ...baselineProbe, yml_status: 'missing', can_push: false }),
    );
    renderModal();
    fireEvent.click(await screen.findByText('acme/widgets'));
    await waitFor(() => {
      expect(screen.getByText(/The demo does not add one/i)).toBeTruthy();
    });
    expect(screen.queryByText(/will be created/i)).toBeNull();
    expect(screen.queryByText(/needs write access/i)).toBeNull();
    const preview = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/api/github/import/preview'))!;
    expect(JSON.parse(String((preview[1] as RequestInit).body))).toEqual({ url: 'https://github.com/acme/widgets' });
  });
});

describe('ImportFromGitHubModal — URL length limit', () => {
  it('the repo URL holds at most TEXT.repoUrl (200) characters', () => {
    renderModal();
    expect((screen.getByLabelText(/GitHub repository URL/i) as HTMLInputElement).maxLength).toBe(200);
  });
});

describe('ImportFromGitHubModal — a refused preview never shows a code or a status', () => {
  async function preview(respond: () => Promise<Response>) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (global.fetch as ReturnType<typeof vi.fn>).mockImplementationOnce(respond);
    renderModal();
    fireEvent.change(screen.getByLabelText(/GitHub repository URL/i), {
      target: { value: 'https://github.com/acme/widgets' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
    return screen.findByRole('alert');
  }

  it.each([
    [500, { error: 'github_unavailable' }, 'Import failed. Try again.'],
    [502, {}, 'Import failed. Try again.'],
    [429, { error: 'rate_limited' }, 'Import failed. Too many imports in a short time. Try again in a few minutes.'],
    [400, { error: 'invalid_url' }, 'Invalid URL.'],
  ])('%i %j shows "%s"', async (status, body, shown) => {
    const alert = await preview(async () => mockResponse(status, body));
    await waitFor(() => expect(alert.textContent).toBe(shown));
    expect(alert.textContent).not.toMatch(/HTTP|github_unavailable|invalid_url|\(\d{3}\)/);
  });

  it('a network failure shows the import line\'s sentence, not the exception text', async () => {
    const alert = await preview(async () => {
      throw new TypeError('Failed to fetch');
    });
    await waitFor(() => expect(alert.textContent).toBe('Import failed. Try again.'));
  });
});
