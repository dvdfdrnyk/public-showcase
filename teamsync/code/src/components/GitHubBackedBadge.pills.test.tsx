// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, screen } from '@testing-library/react';
import GitHubBackedBadge from './GitHubBackedBadge';

/**
 * Row 7 (v2.0.10): the storage badges are on the pill rule and pinned to its
 * height (h-(--btn-h): one line plus btn-pad-0.5 twice), so the badge keeps
 * its box when the fonts swap in.
 */

afterEach(() => cleanup());

const v2 = { _id: 'p1', github_repos: [{ owner: 'acme', name: 'app', default_branch: 'main' }] };
const v1 = { _id: 'p2', github_repos: [] };

describe('the GitHub-backed and MongoDB badges', () => {
  it('are pinned to the pill rule’s height at both sizes', () => {
    for (const size of ['sm', 'md'] as const) {
      render(
        <>
          <GitHubBackedBadge project={v2} size={size} />
          <GitHubBackedBadge project={v1} size={size} />
        </>,
      );
      for (const id of ['github-backed-badge-v2', 'github-backed-badge-v1']) {
        const badge = screen.getByTestId(id);
        expect(badge.className).toMatch(/\bbtn-trim btn-pad-0\.5 h-\(--btn-h\)/);
        // A fixed px line height, so --btn-h is a fixed px height.
        expect(badge.style.lineHeight).toBe(size === 'sm' ? '14px' : '16px');
      }
      cleanup();
    }
  });
});
