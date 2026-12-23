// @vitest-environment jsdom
/**
 * Tests for RepoTabBody — the pure REPO-tab renderer split out of RepoTabContent
 * in the v2.1 nav-latency pass (P1c). RepoTabContent itself is a thin
 * `use(dataPromise)` shell around this body; testing the body directly (data
 * passed in, no promise/Suspense plumbing) covers every discriminant it maps to
 * a surface. ProjectRepoView is mocked (the dynamic CodeMirror chunk is
 * irrelevant here).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RepoTabBody, type RepoTabData } from './RepoTabContent';
import type { ProjectListItem } from '@/types/project';

// Mock the code-split ProjectRepoView so the success branch is observable.
vi.mock('./ProjectRepoView', () => ({
  ProjectRepoView: (props: { owner: string; name: string }) => {
    const React = require('react');
    return React.createElement(
      'div',
      { 'data-testid': 'mock-repo-view' },
      `repo view ${props.owner}/${props.name}`,
    );
  },
}));

function makeProject(overrides: Partial<ProjectListItem> = {}): ProjectListItem {
  return {
    _id: 'p1',
    title: 'Test Project',
    classification: 'coding',
    github_repos: [{ owner: 'acme', name: 'widgets', default_branch: 'main' }],
    ...overrides,
  } as unknown as ProjectListItem;
}

function renderBody(data: RepoTabData, project = makeProject()) {
  return render(<RepoTabBody data={data} project={project} onShowToast={vi.fn()} />);
}

describe('RepoTabBody', () => {
  it('renders ProjectRepoView when the structure resolves', async () => {
    renderBody({
      repoStructure: { sections: [] } as unknown as RepoTabData['repoStructure'],
      repoStructureError: null,
      repoAccess: { access: true, default_branch: 'main' },
    });
    // ProjectRepoView is a next/dynamic chunk — mounts a microtask after render.
    expect(await screen.findByTestId('mock-repo-view')).toBeTruthy();
  });

  it('renders the sign-in panel on no_github_token', () => {
    renderBody({ repoStructure: null, repoStructureError: 'no_github_token', repoAccess: null });
    const link = screen.getByRole('link', { name: /Sign in with GitHub/i });
    expect(link.getAttribute('href')).toBe('/api/auth/github/start');
  });

  it('renders the no-access panel + refresh button when access is false', () => {
    renderBody({
      repoStructure: null,
      repoStructureError: 'no_repo_access',
      repoAccess: { access: false, default_branch: null },
    });
    expect(screen.getByTestId('no-access-panel')).toBeTruthy();
    expect(screen.getByTestId('refresh-access-button')).toBeTruthy();
  });

  it('renders the data-integrity panel', () => {
    renderBody({
      repoStructure: null,
      repoStructureError: 'data_integrity_violation',
      repoAccess: { access: true, default_branch: 'main' },
    });
    expect(screen.getByText(/missing a profile selection/i)).toBeTruthy();
  });

  it('renders the repo-not-found panel', () => {
    renderBody({
      repoStructure: null,
      repoStructureError: 'repo_not_found',
      repoAccess: { access: true, default_branch: 'main' },
    });
    expect(screen.getByText(/could not be loaded/i)).toBeTruthy();
  });

  describe('session_expired', () => {
    const orig = window.location;
    beforeEach(() => {
      Object.defineProperty(window, 'location', {
        configurable: true,
        writable: true,
        value: { href: '', pathname: '/projects/p1' },
      });
    });
    afterEach(() => {
      Object.defineProperty(window, 'location', { configurable: true, writable: true, value: orig });
    });

    it('redirects to /login on session_expired', async () => {
      renderBody({ repoStructure: null, repoStructureError: 'session_expired', repoAccess: null });
      // The redirect fires from a mount effect.
      await vi.waitFor(() =>
        expect(window.location.href).toContain('/login?error=session_expired'),
      );
      expect(window.location.href).toContain('return_to=');
    });
  });
});
