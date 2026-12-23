/**
 * The profile picture's allowed shapes (lib/avatar-url.ts), shared by the
 * account route and Settings: none, one of the app's own files, or a GitHub
 * avatar, at most TEXT.avatarUrl characters.
 */
import { describe, it, expect } from 'vitest';
import { isAllowedAvatarUrl, isGitHubAvatarUrl } from './avatar-url';
import { TEXT } from './limits';

const GITHUB = 'https://avatars.githubusercontent.com/';

describe('isAllowedAvatarUrl', () => {
  it('takes null, an /api/files id, and a GitHub avatar (what sign-in stores)', () => {
    for (const value of [
      null,
      '/api/files/0123456789abcdef01234567',
      '/api/files/0123456789ABCDEF01234567',
      `${GITHUB}u/12345678?v=4`,
      `${GITHUB}u/1?v=4&s=460`,
    ]) {
      expect(isAllowedAvatarUrl(value), String(value)).toBe(true);
    }
  });

  it('takes exactly TEXT.avatarUrl characters, and refuses one more', () => {
    const at = (n: number) => `${GITHUB}u/1?${'v'.repeat(n - GITHUB.length - 4)}`;
    expect(at(TEXT.avatarUrl)).toHaveLength(TEXT.avatarUrl);
    expect(isAllowedAvatarUrl(at(TEXT.avatarUrl))).toBe(true);
    expect(isAllowedAvatarUrl(at(TEXT.avatarUrl + 1))).toBe(false);
    expect(isGitHubAvatarUrl(at(TEXT.avatarUrl + 1))).toBe(false);
  });

  it('refuses any other host, scheme or shape', () => {
    for (const value of [
      undefined,
      '',
      42,
      { $gt: '' },
      'https://example.com/a.png',
      'http://avatars.githubusercontent.com/u/1',
      'https://avatars.githubusercontent.com',
      'https://avatars.githubusercontent.com.evil.example/u/1',
      'https://avatars.githubusercontent.com@evil.example/u/1',
      'https://avatars.githubusercontent.com/u/1 x',
      'https://avatars.githubusercontent.com/u/1"><script>',
      'data:image/png;base64,AAAA',
      'javascript:alert(1)',
      '//evil.example/x.png',
      '/api/files/0123456789abcdef0123456',
      '/api/files/0123456789abcdef012345678',
      '/api/files/0123456789abcdef01234567/x',
    ]) {
      expect(isAllowedAvatarUrl(value), JSON.stringify(value)).toBe(false);
    }
  });

  it('isGitHubAvatarUrl takes only the GitHub host', () => {
    expect(isGitHubAvatarUrl(`${GITHUB}u/1?v=4`)).toBe(true);
    expect(isGitHubAvatarUrl('/api/files/0123456789abcdef01234567')).toBe(false);
    expect(isGitHubAvatarUrl(null)).toBe(false);
  });
});
