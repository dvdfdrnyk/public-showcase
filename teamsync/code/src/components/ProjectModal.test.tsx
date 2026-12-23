// @vitest-environment jsdom
/**
 * New and Edit project's exits (A1, v2.0.11): with nothing typed (New) or
 * nothing changed (Edit), Escape, a backdrop click, Cancel and ✕ close it at
 * once; with input they ask "Discard?" first, and Discard closes it. New
 * project counts what Save doesn't weigh too (the body in a new project).
 */
import React from 'react';
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import ProjectModal from './ProjectModal';
import type { ProjectListItem } from '@/types/project';
import { expectAsksBeforeDiscarding, expectClosesAtOnce } from '@/test-utils/discard-guard';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn() }),
}));

const PROJECT = {
  _id: 'p1',
  title: 'Harbor Mobile',
  description: 'The app',
  project_body: '',
  paths: [],
  tags: [],
  status: 'active',
  tracking_mode: 'manual',
  contributors: [],
} as unknown as ProjectListItem;

function renderModal(mode: 'create' | 'edit') {
  const onClose = vi.fn();
  render(
    <ProjectModal
      isOpen
      mode={mode}
      project={mode === 'edit' ? PROJECT : undefined}
      availableTags={[]}
      onSuccess={vi.fn()}
      onClose={onClose}
    />,
  );
  return onClose;
}

const exits = () => [
  screen.getByRole('button', { name: 'Cancel' }),
  screen.getByRole('button', { name: 'Close modal' }),
];

beforeEach(() => {
  global.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })) as unknown as typeof fetch;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ProjectModal asks before input is discarded (A1, v2.0.11)', () => {
  it('New project, empty: Escape, a backdrop click, Cancel and ✕ close it at once', () => {
    expectClosesAtOnce(renderModal('create'), exits);
  });

  it.each([
    ['a title', 'proj-title', 'Harbor'],
    ['only a body', 'proj-body', 'Notes'],
  ])('New project with %s: they ask "Discard?"; Discard closes it', (_what, id, value) => {
    const onClose = renderModal('create');
    fireEvent.change(document.getElementById(id)!, { target: { value } });
    expectAsksBeforeDiscarding(onClose, exits);
  });

  it('Edit project, unchanged: they close at once', () => {
    expectClosesAtOnce(renderModal('edit'), exits);
  });

  it('Edit project with a changed title: they ask "Discard?"; Discard closes it', () => {
    const onClose = renderModal('edit');
    fireEvent.change(document.getElementById('proj-title')!, { target: { value: 'Harbor Mobile 2' } });
    expectAsksBeforeDiscarding(onClose, exits);
  });
});
