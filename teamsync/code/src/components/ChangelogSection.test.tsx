// @vitest-environment jsdom
/**
 * ChangelogSection (v2.0.6): the CHANGELOGS tab body. Verifies the selector /
 * selection / empty-state logic. MarkdownRenderer is mocked to a passthrough so
 * these cases assert WHICH bucket's content is handed to the renderer, without
 * depending on markdown internals (covered by MarkdownRenderer's own tests).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ChangelogSection from './ChangelogSection';
import type { ChangelogEntry } from '@/jobs/utils/changelog-ingest';

vi.mock('./MarkdownRenderer', () => ({
  MarkdownRenderer: ({ body }: { body: string }) => {
    const React = require('react');
    return React.createElement('div', { 'data-testid': 'md-body' }, body);
  },
}));

// ChangelogSection reads usePathname() to derive the `/projects/<idOrSlug>`
// segment for the refresh fetch URL (the caller does not pass a projectId prop).
vi.mock('next/navigation', () => ({
  usePathname: () => '/projects/p1',
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

const entry = (
  bucket: string,
  content: string,
  kind: 'version' | 'date' = 'version',
): ChangelogEntry => ({ bucket, kind, content });

describe('ChangelogSection', () => {
  it('renders the empty state (no dropdown) when there are no changelogs', () => {
    render(<ChangelogSection changelogs={[]} />);
    expect(screen.getByText(/no changelogs yet/i)).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('renders a single changelog without a dropdown, showing the bucket label', () => {
    render(
      <ChangelogSection
        changelogs={[entry('v2.0.5', '# Changelog — v2.0.5\n\n## Added\n- Thing')]}
      />,
    );
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText('v2.0.5')).toBeTruthy();
    expect(screen.getByTestId('md-body').textContent).toContain('## Added');
  });

  it('shows the newest changelog first, with a dropdown when there are several', () => {
    render(
      <ChangelogSection
        changelogs={[entry('v2.1.0', 'newest body'), entry('v2.0.5', 'older body')]}
      />,
    );
    expect(screen.getByRole('combobox')).toBeTruthy();
    // Newest (index 0) selected by default; its body is rendered.
    expect(screen.getByTestId('md-body').textContent).toBe('newest body');
    // First option is tagged "(latest)".
    expect(screen.getByRole('option', { name: /v2\.1\.0 \(latest\)/i })).toBeTruthy();
  });

  it('switches the rendered body when a previous version is selected', () => {
    render(
      <ChangelogSection
        changelogs={[entry('v2.1.0', 'newest body'), entry('v2.0.5', 'older body')]}
      />,
    );
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '1' } });
    expect(screen.getByTestId('md-body').textContent).toBe('older body');
  });

  it('refresh re-pulls the changelog from the endpoint and updates the render', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ changelogs: [entry('v3.0.0', 'refreshed body')] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<ChangelogSection changelogs={[entry('v2.0.5', 'stale body')]} />);
    // Pre-refresh: the server-seeded (stale) bucket is shown.
    expect(screen.getByTestId('md-body').textContent).toBe('stale body');

    fireEvent.click(screen.getByTestId('changelog-refresh-button'));

    // Hits the changelog endpoint for the id/slug derived from the pathname
    // (/projects/p1), with a no-store fetch so the pull is always fresh.
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/projects/p1/changelog',
      expect.objectContaining({ cache: 'no-store' }),
    );

    // After the fetch resolves, the refreshed bucket replaces the stale one and
    // the newest entry (index 0) is reselected.
    await screen.findByText('refreshed body');
    expect(screen.getByTestId('md-body').textContent).toBe('refreshed body');
    expect(screen.getByText('v3.0.0')).toBeTruthy();
  });

  it('exposes the refresh button in the empty state and populates from a pull', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ changelogs: [entry('2026-07-10', 'freshly committed')] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<ChangelogSection changelogs={[]} />);
    // Empty state still shows, but the refresh affordance is reachable.
    expect(screen.getByText(/no changelogs yet/i)).toBeTruthy();
    const button = screen.getByTestId('changelog-refresh-button');

    fireEvent.click(button);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/projects/p1/changelog',
      expect.objectContaining({ cache: 'no-store' }),
    );

    // The pull swaps the empty state out for the freshly-pulled bucket.
    await screen.findByText('freshly committed');
    expect(screen.queryByText(/no changelogs yet/i)).toBeNull();
  });
});
