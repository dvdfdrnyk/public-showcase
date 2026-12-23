// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import GithubLink from './GithubLink';
import GithubOnlyLink from './GithubOnlyLink';
import { REPO_LOOKUP_URL, resetLinkChecksForTests } from './link-checks';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import { DEMO_TOAST_EVENT } from '@/components/demo/demo-client';
import { DEMO_FILE_LINK_TOAST, DEMO_LINK_TOAST } from '@/lib/demo';

/**
 * Every github.com link (v2.0.10 row 8, C2): it opens its TeamSync page when
 * the lazy check finds one, in the same tab; otherwise GitHub in a new tab.
 * In the demo copy a link never points at GitHub: with no TeamSync page it is
 * plain text that shows the demo toast (the file text for a file, Q9's text
 * for anything else). GitHub-only links open a new tab, or are plain text with
 * Q9's toast in the demo.
 */

const ID = '0123456789abcdef01234567';
let paints: Array<() => void> = [];
let idles: Array<() => void> = [];
let fetchMock: ReturnType<typeof vi.fn>;
let toasts: string[] = [];
const onToast = (e: Event) => toasts.push((e as CustomEvent<string>).detail);

const settle = () => new Promise((r) => setTimeout(r, 0));
/** The page draws, then the browser goes idle (twice: a file needs the repo, then its file list). */
async function drawAndIdle() {
  await act(async () => {
    for (let i = 0; i < 3; i++) {
      const p = paints;
      paints = [];
      p.forEach((f) => f());
      await settle();
      const q = idles;
      idles = [];
      q.forEach((f) => f());
      await settle();
    }
  });
}

function routeFetch(projects: Record<string, unknown>, paths: string[] = []) {
  fetchMock.mockImplementation((url: string) => {
    const u = new URL(url, 'http://localhost');
    if (u.pathname === REPO_LOOKUP_URL) {
      const answer = u.searchParams.getAll('repo').map((r) => projects[r.toLowerCase()] ?? null);
      return Promise.resolve({ ok: true, json: async () => ({ projects: answer }) });
    }
    if (u.pathname.endsWith('/repo/paths')) return Promise.resolve({ ok: true, json: async () => ({ paths }) });
    return Promise.resolve({ ok: false, json: async () => ({}) });
  });
}

const githubHrefs = (root: HTMLElement) =>
  [...root.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')!).filter((h) => h.includes('github.com'));

beforeEach(() => {
  paints = [];
  idles = [];
  toasts = [];
  resetLinkChecksForTests({ afterPaint: (f) => paints.push(f), whenIdle: (f) => idles.push(f) });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  window.addEventListener(DEMO_TOAST_EVENT, onToast);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.removeEventListener(DEMO_TOAST_EVENT, onToast);
  delete document.documentElement.dataset.demo;
  resetLinkChecksForTests();
});

describe('in the team app', () => {
  it('a link to any other host renders exactly as before', () => {
    render(<GithubLink href="https://example.com/a" className="c">x</GithubLink>);
    const a = screen.getByText('x');
    expect(a.getAttribute('href')).toBe('https://example.com/a');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a github.com link starts as GitHub in a new tab, then opens its TeamSync page in this tab', async () => {
    routeFetch({ 'acme/web': { ref: 'web', id: ID, default_branch: 'main' } });
    render(<GithubLink href="https://github.com/acme/web/issues/9">issue</GithubLink>);
    let a = screen.getByText('issue');
    expect(a.getAttribute('href')).toBe('https://github.com/acme/web/issues/9');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.dataset.link).toBe('github');
    expect(fetchMock).not.toHaveBeenCalled(); // the check waits for the page to draw

    await drawAndIdle();
    a = screen.getByText('issue');
    expect(a.getAttribute('href')).toBe('/projects/web?tab=inbox&issue=9');
    expect(a.getAttribute('target')).toBeNull();
    expect(a.dataset.link).toBe('teamsync');
  });

  it('stays GitHub (the fallback) when there is no TeamSync page', async () => {
    routeFetch({});
    render(<GithubLink href="https://github.com/acme/web/blob/main/a.md">file</GithubLink>);
    await drawAndIdle();
    const a = screen.getByText('file');
    expect(a.getAttribute('href')).toBe('https://github.com/acme/web/blob/main/a.md');
    expect(a.getAttribute('target')).toBe('_blank');
  });

  it('a file opens the Repo tab at that file when the repo holds it', async () => {
    routeFetch({ 'acme/web': { ref: 'web', id: ID, default_branch: 'main' } }, ['docs/a.md']);
    render(<GithubLink href="https://github.com/acme/web/blob/main/docs/a.md">file</GithubLink>);
    await drawAndIdle();
    expect(screen.getByText('file').getAttribute('href')).toBe('/projects/web?tab=repo&file=docs%2Fa.md');
  });

  it('a GitHub-only link opens GitHub in a new tab', () => {
    render(<GithubOnlyLink href="https://github.com/acme/web/commit/abc">commit</GithubOnlyLink>);
    const a = screen.getByText('commit');
    expect(a.getAttribute('href')).toBe('https://github.com/acme/web/commit/abc');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('markdown links go through it, every renderer included', async () => {
    routeFetch({ 'acme/web': { ref: 'web', id: ID, default_branch: 'main' } });
    render(<MarkdownRenderer body={'See [the bug](https://github.com/acme/web/issues/9) and [docs](https://example.com).'} />);
    await drawAndIdle();
    expect(screen.getByText('the bug').getAttribute('href')).toBe('/projects/web?tab=inbox&issue=9');
    expect(screen.getByText('docs').getAttribute('href')).toBe('https://example.com');
  });
});

describe('in the demo copy: never a link to GitHub', () => {
  beforeEach(() => {
    document.documentElement.dataset.demo = '1';
  });

  it('a link with no TeamSync page is plain text; tapping it shows Q9’s toast', async () => {
    routeFetch({});
    const { container } = render(<GithubLink href="https://github.com/teamsync-sample-co/web/commit/abc">commit</GithubLink>);
    expect(githubHrefs(container)).toEqual([]);
    await drawAndIdle();
    const text = screen.getByText('commit');
    expect(text.tagName).toBe('SPAN');
    expect(text.getAttribute('href')).toBeNull();
    expect(text.dataset.link).toBe('demo-text');
    fireEvent.click(text);
    expect(toasts).toEqual([DEMO_LINK_TOAST]);
    expect(githubHrefs(container)).toEqual([]);
  });

  it('a file with no TeamSync page shows the approved file toast', async () => {
    routeFetch({ 'teamsync-sample-co/web': { ref: 'web', id: ID, default_branch: 'main' } }, []);
    render(<GithubLink href="https://github.com/teamsync-sample-co/web/blob/main/gone.md">gone.md</GithubLink>);
    await drawAndIdle();
    fireEvent.keyDown(screen.getByText('gone.md'), { key: 'Enter' });
    expect(toasts).toEqual([DEMO_FILE_LINK_TOAST]);
  });

  it('a link with a TeamSync page becomes that link', async () => {
    routeFetch({ 'teamsync-sample-co/web': { ref: 'web', id: ID, default_branch: 'main' } });
    const { container } = render(<GithubLink href="https://github.com/teamsync-sample-co/web/issues/3">issue</GithubLink>);
    await drawAndIdle();
    expect(screen.getByText('issue').getAttribute('href')).toBe('/projects/web?tab=inbox&issue=3');
    expect(githubHrefs(container)).toEqual([]);
  });

  it('a tap before the check answers asks at once, then shows the toast', async () => {
    routeFetch({});
    render(<GithubLink href="https://github.com/teamsync-sample-co/web/issues/3">issue</GithubLink>);
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByText('issue'));
      await settle();
      await settle();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(paints).toHaveLength(1); // it didn't wait for the paint
    expect(toasts).toEqual([DEMO_LINK_TOAST]);
  });

  it('a GitHub-only link is plain text with Q9’s toast', () => {
    const { container } = render(
      <GithubOnlyLink href="https://github.com/apps/teamsync-app/installations/new">Install</GithubOnlyLink>,
    );
    expect(githubHrefs(container)).toEqual([]);
    fireEvent.click(screen.getByText('Install'));
    expect(toasts).toEqual([DEMO_LINK_TOAST]);
  });

  it('markdown in the demo holds no github.com href at any point', async () => {
    routeFetch({});
    const { container } = render(
      <MarkdownRenderer body={'[a](https://github.com/teamsync-sample-co/web/pull/1) [b](https://github.com/teamsync-sample-co/web/blob/main/x.md)'} />,
    );
    expect(githubHrefs(container)).toEqual([]);
    await drawAndIdle();
    expect(githubHrefs(container)).toEqual([]);
    expect(fetchMock.mock.calls.every((c) => !String(c[0]).includes('github.com'))).toBe(true);
  });
});

describe('the server’s HTML', () => {
  it('holds no GitHub href (the hydration render draws the link without one)', () => {
    const html = renderToString(
      <div>
        <GithubLink href="https://github.com/acme/web/issues/9">a</GithubLink>
        <GithubOnlyLink href="https://github.com/acme/web/commit/abc">b</GithubOnlyLink>
        <GithubLink href="https://example.com/">c</GithubLink>
      </div>,
    );
    expect(html).not.toContain('github.com');
    expect(html).toContain('href="https://example.com/"');
  });
});
