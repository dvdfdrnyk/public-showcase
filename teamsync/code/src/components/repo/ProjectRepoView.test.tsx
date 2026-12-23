// @vitest-environment jsdom
/**
 * Test scaffold for ProjectRepoView orchestrator.
 *
 * `it.todo` placeholders matching the v1 testing convention (tdd_mode=false).
 * Updated 2026-07-03 for the VSCode-like workbench reorg: the former vertical
 * section stack is now a two-pane RepoWorkbench (left explorer + open-files
 * tab strip + bounded content pane, README open by default). The orchestrator
 * still owns the banners, header, freshness footer, Refresh, and Updated
 * toast; per-section/file rendering moved into RepoWorkbench / FileContentPane
 * / the adapted CodeFileTree.
 *
 * Covered surfaces:
 *   - Banner conditional rendering: rate-limit, invalid-yml, deviation.
 *   - Last-fetched footer: relative time + title-attr tooltip (ISO + sha +
 *     source + TRUNCATED).
 *   - Manual Refresh button POST + page reload.
 *   - UpdatedToast on useRepoRefresh.onUpdated.
 *   - Workbench: README opens by default in the content pane.
 *   - Explorer opens a file into a closable tab; close (×) removes it.
 *   - file_tree sections render the adapted CodeFileTree in the explorer.
 *   - Outreach sections (contacts_grid / interactions_timeline / notes_list)
 *     are reachable as explorer leaves that open the aggregate view.
 *   - Long-file content scrolls within the bounded content region.
 *   - Cross-profile leak guard (no outreach components in coding render and
 *     vice versa).
 *
 * REAL tests (below the scaffold): the Phase 16 file-visibility "Show
 * non-renderable" toolbar toggle (todo 2026-05-26, C-tests). Post-reorg,
 * ProjectRepoView passes `showNonRenderable` down to RepoWorkbench, which
 * threads it into each CodeFileTree — so these tests mock RepoWorkbench and
 * assert on the prop it receives. CodeFileTree's own use of the flag (grayed
 * rendering) is covered directly in CodeFileTree.test.tsx (D-tests).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';

// ── Mocks ─────────────────────────────────────────────────────────────────
// RepoWorkbench is mocked to a marker div that records the props it was
// rendered with — the propagation boundary for `showNonRenderable`.
const wb = vi.hoisted(() => ({
  lastProps: null as Record<string, unknown> | null,
}));
vi.mock('./RepoWorkbench', () => ({
  RepoWorkbench: (props: Record<string, unknown>) => {
    wb.lastProps = props;
    const React = require('react');
    return React.createElement('div', {
      'data-testid': 'mock-workbench',
      'data-show-non-renderable': String(props.showNonRenderable),
    });
  },
}));

// Hooks with fetch/effect side effects — neutralized so the orchestrator
// renders in isolation.
vi.mock('@/hooks/useRepoRefresh', () => ({ useRepoRefresh: vi.fn() }));
vi.mock('@/hooks/useFilePermissions', () => ({
  useFilePermissions: () => ({ state: 'idle', canPush: false }),
}));
vi.mock('@/hooks/useWikilinkResolver', () => ({
  useWikilinkResolver: () => ({ resolve: vi.fn() }),
}));
vi.mock('@/components/wikilink/ObsidianModeToggle', () => ({ default: () => null }));
vi.mock('@/components/repo/WikilinkBuildBar', () => ({ WikilinkBuildBar: () => null }));

import { ProjectRepoView, type StructureResponse } from './ProjectRepoView';

describe('ProjectRepoView', () => {
  it.todo('renders RateLimitBanner when initial.rate_limit.remaining < 100');
  it.todo('does NOT render RateLimitBanner when remaining >= 100');
  it.todo('renders InvalidYmlBanner when yml_errors has an error-severity entry');
  it.todo('renders ConventionDeviationBanner when deviations.length > 0');
  it.todo('renders Last fetched footer with relative time');
  it.todo('footer title attribute shows ISO timestamp + source SHA + source value');
  it.todo('footer title attribute includes TRUNCATED marker when initial.truncated=true');
  it.todo('manual refresh button POSTs to /repo/refresh?force=true and reloads page');
  it.todo('Updated toast appears when useRepoRefresh callback fires');
  it.todo('workbench opens README (overview) in the content pane by default');
  it.todo('clicking an explorer file opens it as a closable content tab');
  it.todo('closing a tab (×) removes it and activates a neighbor');
  it.todo('file_tree section renders the adapted CodeFileTree in the left explorer');
  it.todo('contacts_grid explorer leaf opens ContactsGrid in the content pane (outreach)');
  it.todo('interactions_timeline explorer leaf opens InteractionsTimeline (outreach)');
  it.todo('notes_list explorer leaf opens NotesList (outreach)');
  it.todo('does NOT render coding-specific sections when profile is outreach');
  it.todo('does NOT render outreach-specific sections when profile is coding');
});

// ─────────────────────────────────────────────────────────────────────────────
// Phase 16 file-visibility "Show non-renderable" toggle (todo 2026-05-26, C-tests)
// ─────────────────────────────────────────────────────────────────────────────

function makeInitial(overrides: Partial<StructureResponse> = {}): StructureResponse {
  return {
    sections: [],
    fetched_at: new Date().toISOString(),
    source_sha: 'sha123',
    source: 'cache_hit',
    truncated: false,
    rate_limit: null,
    yml_errors: [],
    deviations: { profile: 'coding', deviations: [] },
    ...overrides,
  };
}

function renderView(project_id = 'proj-A') {
  return render(
    <ProjectRepoView
      project_id={project_id}
      owner="acme"
      name="widgets"
      profile="coding"
      initial={makeInitial()}
    />,
  );
}

const keyFor = (id: string) => `teamsync.repo.show-non-renderable.${id}`;

describe('ProjectRepoView — Show non-renderable toggle (Phase 16, C-tests)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    wb.lastProps = null;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('defaults to unchecked when localStorage has no entry for the project', () => {
    renderView('proj-A');
    const cb = screen.getByRole('checkbox') as HTMLInputElement;
    expect(cb.checked).toBe(false);
    expect(
      screen.getByTestId('mock-workbench').getAttribute('data-show-non-renderable'),
    ).toBe('false');
  });

  it("reads 'true' from localStorage on mount", () => {
    window.localStorage.setItem(keyFor('proj-A'), 'true');
    renderView('proj-A');
    const cb = screen.getByRole('checkbox') as HTMLInputElement;
    expect(cb.checked).toBe(true);
  });

  it('per-project keys are independent (proj-A being on does not affect proj-B)', () => {
    window.localStorage.setItem(keyFor('proj-A'), 'true');
    renderView('proj-B');
    const cb = screen.getByRole('checkbox') as HTMLInputElement;
    expect(cb.checked).toBe(false);
  });

  it("writes 'true' / 'false' to the per-project key on click", () => {
    renderView('proj-A');
    const cb = screen.getByRole('checkbox') as HTMLInputElement;

    fireEvent.click(cb); // check
    expect(window.localStorage.getItem(keyFor('proj-A'))).toBe('true');
    expect(cb.checked).toBe(true);

    fireEvent.click(cb); // uncheck
    expect(window.localStorage.getItem(keyFor('proj-A'))).toBe('false');
    expect(cb.checked).toBe(false);
  });

  it('propagates showNonRenderable to RepoWorkbench (→ CodeFileTree)', () => {
    window.localStorage.setItem(keyFor('proj-A'), 'true');
    renderView('proj-A');
    expect(wb.lastProps?.showNonRenderable).toBe(true);
    expect(
      screen.getByTestId('mock-workbench').getAttribute('data-show-non-renderable'),
    ).toBe('true');

    // Toggling off flows the new value straight through.
    fireEvent.click(screen.getByRole('checkbox'));
    expect(wb.lastProps?.showNonRenderable).toBe(false);
  });

  it('SSR-safe: the first synchronous (render-phase) pass never touches localStorage', () => {
    // renderToStaticMarkup runs the render phase only — effects never fire. If
    // the toggle state were read in a useState initializer (instead of a
    // post-hydration effect), getItem WOULD be called here → hydration mismatch.
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem');
    const html = renderToStaticMarkup(
      <ProjectRepoView
        project_id="proj-A"
        owner="acme"
        name="widgets"
        profile="coding"
        initial={makeInitial()}
      />,
    );
    expect(getItemSpy).not.toHaveBeenCalled();
    expect(html).toContain('Show non-renderable');
  });
});


describe('ProjectRepoView — .team-sync.yml problems reach the banner', () => {
  it('renders InvalidYmlBanner with one approved sentence per problem when yml_errors has an error', () => {
    window.sessionStorage.clear();
    render(
      <ProjectRepoView
        project_id="proj-yml"
        owner="acme"
        name="widgets"
        profile="coding"
        initial={makeInitial({
          yml_errors: [
            { severity: 'error', code: 'missing_schema_version' },
            { severity: 'warn', code: 'unknown_nested_key', subject: 'Docs' },
          ],
        })}
      />,
    );
    const items = [...screen.getByTestId('yml-problems').querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toEqual([
      'The file needs a schema_version line. Add schema_version: 2.',
      'render_overrides for Docs must be a group of settings, not a single value.',
    ]);
  });

  it('no banner when there is only a warning', () => {
    window.sessionStorage.clear();
    render(
      <ProjectRepoView
        project_id="proj-yml-2"
        owner="acme"
        name="widgets"
        profile="coding"
        initial={makeInitial({ yml_errors: [{ severity: 'warn', code: 'invalid_gsd_value' }] })}
      />,
    );
    expect(screen.queryByTestId('yml-problems')).toBeNull();
  });
});
