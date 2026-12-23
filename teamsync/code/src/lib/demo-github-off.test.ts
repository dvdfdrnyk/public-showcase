import { describe, it, expect } from 'vitest';
import { DEMO_BLOCKED_HEADER, demoBlockedAction, demoBlockedToast, demoGitHubFeatureMessage } from './demo';

describe('demoBlockedAction: a write refused by the demo copy’s blocked list', () => {
  it('names the action only for a 403 carrying a known action', () => {
    expect(demoBlockedAction(new Response('{}', { status: 403, headers: { [DEMO_BLOCKED_HEADER]: 'github' } }))).toBe('github');
    expect(demoBlockedAction(new Response('{}', { status: 403, headers: { [DEMO_BLOCKED_HEADER]: 'nonsense' } }))).toBeNull();
    expect(demoBlockedAction(new Response('{}', { status: 403 }))).toBeNull();
    expect(demoBlockedAction(new Response('{}', { status: 200, headers: { [DEMO_BLOCKED_HEADER]: 'github' } }))).toBeNull();
  });

  it('fills the approved templates', () => {
    expect(demoBlockedToast('GitHub')).toBe('Demo copy: GitHub is switched off in the demo.');
    expect(demoGitHubFeatureMessage('Repo')).toBe('Repo needs GitHub, which is switched off in this demo copy.');
  });
});
