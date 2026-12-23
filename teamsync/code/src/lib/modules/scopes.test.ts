import { describe, it, expect } from 'vitest';
import { SCOPE_REGISTRY, isSensitive, autoGrantable, type ScopeString } from './scopes';

/**
 * Phase 18 (PC-04) Plan 18-01 — scope registry unit tests (Tests 8-10).
 *
 * The 6-scope vocabulary (OD-7) + the sensitivity / auto-grant classification
 * that the consent UX (18-04) and the ModuleHost scope-check seam (host.ts)
 * build against.
 */
describe('SCOPE_REGISTRY', () => {
  it('Test 8: enumerates exactly 6 scopes', () => {
    expect(Object.keys(SCOPE_REGISTRY)).toHaveLength(6);
  });

  it('contains the locked OD-7 scope keys', () => {
    expect(Object.keys(SCOPE_REGISTRY).sort()).toEqual(
      ['ai.invoke', 'notifications.send', 'read.projects', 'read.repos', 'read.settings', 'write.repos'].sort(),
    );
  });
});

describe('isSensitive', () => {
  it('Test 9: write.repos / ai.invoke / notifications.send are sensitive', () => {
    expect(isSensitive('write.repos')).toBe(true);
    expect(isSensitive('ai.invoke')).toBe(true);
    expect(isSensitive('notifications.send')).toBe(true);
  });

  it('Test 9: the three read.* scopes are NOT sensitive', () => {
    expect(isSensitive('read.projects')).toBe(false);
    expect(isSensitive('read.repos')).toBe(false);
    expect(isSensitive('read.settings')).toBe(false);
  });
});

describe('autoGrantable', () => {
  it('Test 10: non-sensitive + first-party is auto-grantable', () => {
    expect(autoGrantable('read.projects', true)).toBe(true);
  });

  it('Test 10: non-sensitive + third-party is NOT auto-grantable', () => {
    expect(autoGrantable('read.projects', false)).toBe(false);
  });

  it('Test 10: sensitive scope is never auto-grantable, even first-party', () => {
    expect(autoGrantable('write.repos', true)).toBe(false);
  });

  it('a sensitive scope is not auto-grantable for third-party either', () => {
    const s: ScopeString = 'ai.invoke';
    expect(autoGrantable(s, false)).toBe(false);
  });
});
