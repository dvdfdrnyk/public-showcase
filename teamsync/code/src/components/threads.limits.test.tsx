// @vitest-environment jsdom
/**
 * Threads and replies take their limits from lib/limits.ts: the thread
 * search (TEXT.search), the synopsis when creating and when editing inline
 * (TEXT.synopsis, both the same now), thread bodies (TEXT.threadBody) and
 * replies (TEXT.replyBody). What code sets (a picked @mention, a markdown
 * shortcut) is held to the same limit, and a reply image over 5 MB is refused
 * before it is queued, with the upload route's own sentence.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import ThreadList from './ThreadList';
import ThreadModal from './ThreadModal';
import ThreadCard from './ThreadCard';
import ReplyComposer from './ReplyComposer';
import ReplyItem from './ReplyItem';
import { IMAGE_TOO_LARGE } from '@/lib/upload-error';
import { TEXT } from '@/lib/limits';
import { clipText, withinLimit } from './text-limits';
import { expectAsksBeforeDiscarding, expectClosesAtOnce } from '@/test-utils/discard-guard';

const THREAD = {
  _id: 't1',
  project_id: 'p1',
  source: 'manual' as const,
  author_id: 'u1',
  authorship: { origin: 'manual' as const, modified_by: null, modified_at: null, edit_count: 0 },
  synopsis: 'A synopsis',
  synopsis_history: [],
  body: 'A body',
  replies: [],
  is_pinned: false,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
};

beforeEach(() => {
  global.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ accounts: [{ _id: 'u2', name: 'Alice' }] }) })) as unknown as typeof fetch;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  URL.createObjectURL = vi.fn(() => 'blob:x');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const maxLengthOf = (el: HTMLElement) => (el as HTMLInputElement | HTMLTextAreaElement).maxLength;

describe('text-limits helpers', () => {
  it('clipText cuts to the limit and never splits a surrogate pair', () => {
    expect(clipText('abcdef', 4)).toBe('abcd');
    expect(clipText('abc', 4)).toBe('abc');
    expect(clipText('ab😀', 3)).toBe('ab');
  });

  it('withinLimit refuses a change that grows past the limit, and allows any other', () => {
    expect(withinLimit('abcdef', 'abcd', 5)).toBe('abcd');
    expect(withinLimit('abcde', 'abcd', 5)).toBe('abcde');
    expect(withinLimit('abcdef', 'abcdefg', 5)).toBe('abcdef');
  });
});

describe('thread fields', () => {
  it('thread search holds at most 100 characters', () => {
    render(
      <ThreadList
        initialThreads={[THREAD as unknown as Record<string, unknown>]}
        projectId="p1"
        accountsMap={new Map()}
        currentUserId="u1"
        onToastError={vi.fn()}
      />,
    );
    expect(maxLengthOf(screen.getByPlaceholderText('Search threads...'))).toBe(100);
  });

  it('New thread: synopsis 2,000 (was 500), body 20,000', () => {
    render(<ThreadModal isOpen projectId="p1" onSuccess={vi.fn()} onClose={vi.fn()} />);
    expect(maxLengthOf(screen.getByPlaceholderText("Press Tab to autofill today's date"))).toBe(TEXT.synopsis);
    expect(TEXT.synopsis).toBe(2000);
    expect(maxLengthOf(screen.getByPlaceholderText('Additional detail, context, or notes...'))).toBe(20_000);
  });

  it('New thread: a markdown shortcut that would take the body past 20,000 is refused', () => {
    render(<ThreadModal isOpen projectId="p1" onSuccess={vi.fn()} onClose={vi.fn()} />);
    const body = screen.getByPlaceholderText('Additional detail, context, or notes...') as HTMLTextAreaElement;
    fireEvent.change(body, { target: { value: 'x'.repeat(20_000) } });
    body.setSelectionRange(0, 0);
    fireEvent.keyDown(body, { key: 'b', ctrlKey: true });
    expect(body.value).toHaveLength(20_000);
    fireEvent.change(body, { target: { value: 'short' } });
    body.setSelectionRange(0, 5);
    fireEvent.keyDown(body, { key: 'b', ctrlKey: true });
    expect(body.value).toBe('**short**');
  });

  it('inline edits: synopsis 2,000 (same as the create form), body 20,000', () => {
    render(
      <ThreadCard
        thread={THREAD}
        accountsMap={new Map()}
        currentUserId="u1"
        onThreadUpdated={vi.fn()}
        onToastError={vi.fn()}
        onDelete={vi.fn()}
        collapseAllToken={0}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit synopsis' }));
    expect(maxLengthOf(screen.getByDisplayValue('A synopsis'))).toBe(2000);
    fireEvent.click(screen.getByRole('button', { name: 'Edit body' }));
    expect(maxLengthOf(screen.getByDisplayValue('A body'))).toBe(20_000);
  });
});

describe('reply fields', () => {
  function renderComposer() {
    const onToastError = vi.fn();
    render(<ReplyComposer threadId="t1" onSuccess={vi.fn()} onToastError={onToastError} />);
    const box = screen.getByPlaceholderText('Write a reply... (markdown supported)') as HTMLTextAreaElement;
    return { box, onToastError };
  }

  it('the reply box holds at most 10,000 characters', () => {
    const { box } = renderComposer();
    expect(box.maxLength).toBe(10_000);
  });

  it('a picked @mention goes in when it fits, and not when it would take the reply past 10,000', async () => {
    const { box } = renderComposer();
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());

    fireEvent.change(box, { target: { value: 'hi @Al', selectionStart: 6 } });
    await screen.findByText('Alice');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(box.value).toBe('hi @Alice ');

    const full = 'x'.repeat(9_996) + ' @Al';
    fireEvent.change(box, { target: { value: full, selectionStart: full.length } });
    await screen.findByText('Alice');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(box.value).toBe(full);
  });

  it('an image over 5 MB is refused before it is queued, with the upload route\'s sentence', () => {
    const { onToastError } = renderComposer();
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toBe('image/png,image/jpeg,image/gif,image/webp');
    const big = new File(['x'], 'big.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 5_000_001 });
    fireEvent.change(input, { target: { files: [big] } });
    expect(onToastError).toHaveBeenCalledWith(IMAGE_TOO_LARGE);
    expect((screen.getByPlaceholderText('Write a reply... (markdown supported)') as HTMLTextAreaElement).value).toBe('');
  });

  it('editing a reply holds at most 10,000 characters', () => {
    render(
      <ReplyItem
        reply={{ _id: 'r1', author_id: 'u1', body: 'my reply', attachments: [], created_at: '2026-12-01T00:00:00.000Z', edited_at: null, edit_count: 0 }}
        author={{ name: 'Me' }}
        currentUserId="u1"
        threadId="t1"
        onUpdated={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit reply' }));
    expect(maxLengthOf(screen.getByDisplayValue('my reply'))).toBe(10_000);
  });
});

describe('New thread asks before a typed draft is discarded (A1, v2.0.11)', () => {
  const exits = () => [screen.getByRole('button', { name: 'Cancel' })];

  it('empty: Escape, a backdrop click and Cancel close it at once', () => {
    const onClose = vi.fn();
    render(<ThreadModal isOpen projectId="p1" onSuccess={vi.fn()} onClose={onClose} />);
    expectClosesAtOnce(onClose, exits);
  });

  it.each([
    ['a synopsis', "Press Tab to autofill today's date", 'Half a thought'],
    ['a body', 'Additional detail, context, or notes...', 'More detail'],
  ])('with %s: Escape, the backdrop and Cancel ask "Discard?"; Discard closes it', (_what, placeholder, value) => {
    const onClose = vi.fn();
    render(<ThreadModal isOpen projectId="p1" onSuccess={vi.fn()} onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
    expectAsksBeforeDiscarding(onClose, exits);
  });
});
