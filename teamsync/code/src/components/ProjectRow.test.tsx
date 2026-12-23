// @vitest-environment jsdom
/**
 * Focused tests for ProjectRow's split destructive actions (the /projects
 * table view). Mirrors ProjectCard.test.tsx — only the ArchiveIconButton /
 * DeleteIconButton wiring is exercised: accessible names present, and each
 * click routes to its own handler so the two-mode confirm opens with the
 * user's up-front choice.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import ProjectRow from './ProjectRow';
import type { ProjectListItem, AccountListItem } from '@/types/project';

const project = {
  _id: 'p1',
  title: 'Fixture Project',
  description: '',
  status: 'active',
  tracking_mode: 'manual',
  sort_tier: 1,
  tags: [],
  paths: [],
  contributors: [],
  created_at: new Date().toISOString(),
  github_repos: [],
} as unknown as ProjectListItem;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ProjectRow renders a <motion.tr> — mount it inside a real table so jsdom
// doesn't complain about invalid DOM nesting.
function renderRow(props: { onArchive?: () => void; onDelete?: () => void } = {}) {
  return render(
    <table>
      <tbody>
        <ProjectRow project={project} {...props} />
      </tbody>
    </table>,
  );
}

describe('ProjectRow — archive/delete icon pair', () => {
  it('renders both icon buttons with accessible names and routes each click to its own handler', () => {
    const onArchive = vi.fn();
    const onDelete = vi.fn();
    renderRow({ onArchive, onDelete });

    const archiveBtn = screen.getByRole('button', { name: 'Archive project' });
    const deleteBtn = screen.getByRole('button', { name: 'Delete project permanently' });
    expect(archiveBtn.getAttribute('title')).toBe('Archive project');
    expect(deleteBtn.getAttribute('title')).toBe('Delete project permanently');

    fireEvent.click(archiveBtn);
    expect(onArchive).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(deleteBtn);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onArchive).toHaveBeenCalledTimes(1);
  });

  it('omits the icon buttons when no handlers are wired', () => {
    renderRow();
    expect(screen.queryByRole('button', { name: 'Archive project' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete project permanently' })).toBeNull();
  });
});

describe('ProjectRow — slug-preferred link (v2.0.4)', () => {
  function renderWithProject(p: ProjectListItem) {
    return render(
      <table>
        <tbody>
          <ProjectRow project={p} />
        </tbody>
      </table>,
    );
  }

  it('links to the project by slug when a slug is present', () => {
    renderWithProject({ ...project, slug: '23-street' } as unknown as ProjectListItem);
    expect(
      screen.getByRole('link', { name: /Fixture Project/i }).getAttribute('href'),
    ).toBe('/projects/23-street');
  });

  it('falls back to _id in the link when no slug is present', () => {
    renderWithProject(project);
    expect(
      screen.getByRole('link', { name: /Fixture Project/i }).getAttribute('href'),
    ).toBe('/projects/p1');
  });
});

describe('ProjectRow — active-worker indicator morph (E-04, v2.0.7)', () => {
  const accounts = [
    // working on THIS project (p1) — its slot is in the active state
    { _id: 'u1', name: 'Ada Lovelace', tag_color: '#ff8800', working_on_today: ['p1'] },
    // working on something else — does not activate this row's slot
    { _id: 'u2', name: 'Grace Hopper', tag_color: '#00aaff', working_on_today: ['other'] },
  ] as unknown as AccountListItem[];

  function renderWithAccounts(a: AccountListItem[]) {
    return render(
      <table>
        <tbody>
          <ProjectRow project={project} accounts={a} />
        </tbody>
      </table>,
    );
  }

  it('renders one active indicator per active worker, showing the avatar', () => {
    renderWithAccounts(accounts);
    const indicators = screen.getAllByTestId('active-worker-indicator');
    // only u1 is working on p1 → a single slot, in the active state
    expect(indicators).toHaveLength(1);
    expect(indicators[0].getAttribute('data-active')).toBe('true');
    // the worker's avatar (initials) renders inside the active indicator
    expect(screen.getByLabelText('Ada Lovelace')).toBeTruthy();
  });

  it('keeps one persistent indicator in its inactive (line) state, no avatar, when nobody is active', () => {
    renderWithAccounts([
      { _id: 'u2', name: 'Grace Hopper', tag_color: '#00aaff', working_on_today: ['other'] },
    ] as unknown as AccountListItem[]);
    // v2.0.7: slot 0 always persists so the 0<->1 toggle morphs a single element
    // in place — present but inactive (the dash/line), with no avatar rendered.
    const indicators = screen.getAllByTestId('active-worker-indicator');
    expect(indicators).toHaveLength(1);
    expect(indicators[0].getAttribute('data-active')).toBe('false');
    expect(screen.queryByLabelText('Grace Hopper')).toBeNull();
  });
});

describe('ProjectRow — restore (archived filter)', () => {
  it('an archived project offers Restore instead of Archive, and routes the click', () => {
    const onArchive = vi.fn();
    const onRestore = vi.fn();
    render(
      <table>
        <tbody>
          <ProjectRow project={{ ...project, status: 'archived' } as ProjectListItem} onArchive={onArchive} onRestore={onRestore} />
        </tbody>
      </table>,
    );
    expect(screen.queryByRole('button', { name: 'Archive project' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Restore project' }));
    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(onArchive).not.toHaveBeenCalled();
  });

  it('an active project keeps Archive even when a restore handler is wired', () => {
    renderRow({ onArchive: vi.fn() });
    expect(screen.getByRole('button', { name: 'Archive project' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Restore project' })).toBeNull();
  });
});
