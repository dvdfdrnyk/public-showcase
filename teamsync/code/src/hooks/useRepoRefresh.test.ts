/**
 * Test scaffold for useRepoRefresh hook (Plan 11-04 T7).
 *
 * `it.todo` placeholders match the v1 testing convention (tdd_mode=false
 * codebase). Implementation tests fill these in during a future TDD wave
 * or when the hook is exercised by integration testing in Plan 11-05.
 */
import { describe, it } from 'vitest';

describe('useRepoRefresh', () => {
  it.todo('POSTs to /api/projects/[id]/repo/refresh on mount');
  it.todo('calls onUpdated when refresh response has updated=true');
  it.todo('does NOT call onUpdated when refresh response has updated=false');
  it.todo('posts BroadcastChannel message when updated=true and BroadcastChannel exists');
  it.todo('subscribes to BroadcastChannel and calls onUpdated on incoming updated message');
  it.todo('silently no-ops the cross-tab broadcast when BroadcastChannel is undefined');
  it.todo('cleans up BroadcastChannel on unmount via channel.close()');
});
