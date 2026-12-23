import { describe, it, expect } from 'vitest';
import { parseRepoUrl, GITHUB_URL_RE } from './parseRepoUrl';

/**
 * Unit tests for parseRepoUrl — extracted from MigrateRepoWizard.tsx
 * lines 94-102 (Phase 16 Plan 16-02 Task 1).
 *
 * Per CONTEXT D-02: full GitHub URLs only. Each test below pins one
 * behavior promise the parser makes (positive + negative cases).
 */
describe('parseRepoUrl', () => {
  it('parses a canonical https URL', () => {
    expect(parseRepoUrl('https://github.com/owner/repo')).toEqual({
      owner: 'owner',
      name: 'repo',
    });
  });

  it('parses a URL with the .git suffix', () => {
    expect(parseRepoUrl('https://github.com/owner/repo.git')).toEqual({
      owner: 'owner',
      name: 'repo',
    });
  });

  it('parses a URL with a trailing slash', () => {
    expect(parseRepoUrl('https://github.com/owner/repo/')).toEqual({
      owner: 'owner',
      name: 'repo',
    });
  });

  it('parses a URL with dots and hyphens in owner/repo', () => {
    expect(parseRepoUrl('https://github.com/example-org/team-sync')).toEqual({
      owner: 'example-org',
      name: 'team-sync',
    });
  });

  it('trims whitespace before matching', () => {
    expect(parseRepoUrl('  https://github.com/owner/repo  ')).toEqual({
      owner: 'owner',
      name: 'repo',
    });
  });

  it('accepts http:// (regex allows either scheme)', () => {
    expect(parseRepoUrl('http://github.com/owner/repo')).toEqual({
      owner: 'owner',
      name: 'repo',
    });
  });

  it('rejects bare owner/repo (D-02)', () => {
    expect(parseRepoUrl('owner/repo')).toBeNull();
  });

  it('rejects ssh URLs', () => {
    expect(parseRepoUrl('git@github.com:owner/repo.git')).toBeNull();
  });

  it('rejects non-github hosts (T-16-07 SSRF mitigation)', () => {
    expect(parseRepoUrl('https://gitlab.com/owner/repo')).toBeNull();
    expect(parseRepoUrl('https://example.com/owner/repo')).toBeNull();
  });

  it('rejects URLs missing a repo name', () => {
    expect(parseRepoUrl('https://github.com/owner')).toBeNull();
    expect(parseRepoUrl('https://github.com/owner/')).toBeNull();
  });

  it('rejects URLs with extra path segments (subdir)', () => {
    expect(parseRepoUrl('https://github.com/owner/repo/tree/main')).toBeNull();
  });

  it('rejects empty / non-string inputs', () => {
    expect(parseRepoUrl('')).toBeNull();
    expect(parseRepoUrl('   ')).toBeNull();
    // @ts-expect-error — intentional type-violation test for runtime guard
    expect(parseRepoUrl(null)).toBeNull();
    // @ts-expect-error — intentional type-violation test for runtime guard
    expect(parseRepoUrl(undefined)).toBeNull();
  });

  it('exports the GITHUB_URL_RE for direct regex consumers', () => {
    expect(GITHUB_URL_RE).toBeInstanceOf(RegExp);
    expect(GITHUB_URL_RE.test('https://github.com/owner/repo')).toBe(true);
  });
});
