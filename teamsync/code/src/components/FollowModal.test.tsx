// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import FollowModal from './FollowModal';
import { expectAsksBeforeDiscarding, expectClosesAtOnce } from '@/test-utils/discard-guard';

const defaults = {
  thread_reply: true,
  thread_mention: true,
  auto_thread_created: true,
  manual_thread_created: true,
  project_added: true,
  project_removed: true,
  digest: true,
};

afterEach(() => vi.unstubAllGlobals());

describe('FollowModal', () => {
  it('shows a failure, and does not report success, when the follow is not saved', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    const onSuccess = vi.fn();
    const onClose = vi.fn();
    render(
      <FollowModal open projectId="p1" projectName="P" accountId="a1" defaultNotifyOn={defaults} onClose={onClose} onSuccess={onSuccess} />,
    );
    fireEvent.click(screen.getByText('Follow'));
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('reports success when the follow is saved', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    const onSuccess = vi.fn();
    render(
      <FollowModal open projectId="p1" projectName="P" accountId="a1" defaultNotifyOn={defaults} onClose={vi.fn()} onSuccess={onSuccess} />,
    );
    fireEvent.click(screen.getByText('Follow'));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  });
});

describe('FollowModal asks before changed choices are discarded (A1, v2.0.11)', () => {
  const exits = () => [screen.getByRole('button', { name: 'Cancel' })];
  const renderFollow = () => {
    const onClose = vi.fn();
    render(<FollowModal open projectId="p1" projectName="P" accountId="a1" defaultNotifyOn={defaults} onClose={onClose} onSuccess={vi.fn()} />);
    return onClose;
  };

  it('as it opened: Escape, a backdrop click and Cancel close it at once', () => {
    expectClosesAtOnce(renderFollow(), exits);
  });

  it('with a choice changed: they ask "Discard?"; Discard closes it', () => {
    const onClose = renderFollow();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Daily digest' }));
    expectAsksBeforeDiscarding(onClose, exits);
  });

  it('a choice changed and changed back is not input', () => {
    const onClose = renderFollow();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Daily digest' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Daily digest' }));
    expectClosesAtOnce(onClose, exits);
  });
});
