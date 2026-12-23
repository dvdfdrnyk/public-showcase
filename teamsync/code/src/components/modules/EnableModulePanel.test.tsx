// @vitest-environment jsdom
/**
 * EnableModulePanel's exits (A1, v2.0.11): as it opened (the auto-granted
 * scopes ticked and locked), Escape, a backdrop click and Cancel close it at
 * once; a changed grant or a ticked acknowledgment asks "Discard?" first.
 */
import { describe, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import EnableModulePanel from './EnableModulePanel';
import { expectAsksBeforeDiscarding, expectClosesAtOnce } from '@/test-utils/discard-guard';

function renderPanel() {
  const onClose = vi.fn();
  render(
    <EnableModulePanel
      manifest={{ id: 'org.example.guides', name: 'Guides', permissions: ['read.repos', 'write.repos'] }}
      firstParty
      onClose={onClose}
      onEnabled={vi.fn()}
    />,
  );
  return onClose;
}

const exits = () => [screen.getByRole('button', { name: 'Cancel' })];

describe('EnableModulePanel asks before changed grants are discarded (A1, v2.0.11)', () => {
  it('as it opened: Escape, a backdrop click and Cancel close it at once', () => {
    expectClosesAtOnce(renderPanel(), exits);
  });

  it('with a sensitive scope granted: they ask "Discard?"; Discard closes it', () => {
    const onClose = renderPanel();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Write to linked repos' }));
    expectAsksBeforeDiscarding(onClose, exits);
  });

  it('granted and un-granted again is not input', () => {
    const onClose = renderPanel();
    const write = screen.getByRole('checkbox', { name: 'Write to linked repos' });
    fireEvent.click(write);
    fireEvent.click(write);
    expectClosesAtOnce(onClose, exits);
  });
});
