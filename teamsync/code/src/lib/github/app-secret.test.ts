import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  parseGitHubAppSecret,
  getGitHubAppSecret,
  _resetAppSecretCache,
} from './app-secret';

const VALID_BLOB = JSON.stringify({
  app_id: '1000001',
  installation_id: '2000002',
  client_id: 'Iv23exampleclientid',
  client_secret: 'examplesecret',
  private_key_pem: '-----BEGIN RSA PRIVATE KEY-----\nMIIE...\n-----END RSA PRIVATE KEY-----\n',
});

describe('parseGitHubAppSecret (Phase 14 Plan 14-04)', () => {
  let exitSpy: ReturnType<typeof vi.spyOn>;
  let errSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    _resetAppSecretCache();
    delete process.env.GITHUB_APP_SECRET;
    exitSpy = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`process.exit(${code})`);
    }) as never);
    errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    exitSpy.mockRestore();
    errSpy.mockRestore();
  });

  it('happy path: parses a valid JSON blob with all 5 fields', () => {
    const result = parseGitHubAppSecret(VALID_BLOB);
    expect(result.app_id).toBe('1000001');
    expect(result.installation_id).toBe('2000002');
    expect(result.client_id).toBe('Iv23exampleclientid');
    expect(result.client_secret).toBe('examplesecret');
    expect(result.private_key_pem).toContain('-----BEGIN');
  });

  it('exits when raw is undefined', () => {
    expect(() => parseGitHubAppSecret(undefined)).toThrow('process.exit(1)');
  });

  it('exits when raw is empty string', () => {
    expect(() => parseGitHubAppSecret('')).toThrow('process.exit(1)');
  });

  it('exits on malformed JSON', () => {
    expect(() => parseGitHubAppSecret('not-json{')).toThrow('process.exit(1)');
    expect(errSpy.mock.calls.flat().some((arg: unknown) => String(arg).includes('not valid JSON'))).toBe(true);
  });

  it('exits when app_id is missing', () => {
    const blob = JSON.stringify({
      installation_id: '1',
      client_id: 'a',
      client_secret: 'b',
      private_key_pem: '-----BEGIN xyz-----',
    });
    expect(() => parseGitHubAppSecret(blob)).toThrow('process.exit(1)');
  });

  it('exits when private_key_pem is missing', () => {
    const blob = JSON.stringify({
      app_id: '1',
      installation_id: '1',
      client_id: 'a',
      client_secret: 'b',
    });
    expect(() => parseGitHubAppSecret(blob)).toThrow('process.exit(1)');
  });

  it('exits when a required field is empty string', () => {
    const blob = JSON.stringify({
      app_id: '',
      installation_id: '1',
      client_id: 'a',
      client_secret: 'b',
      private_key_pem: '-----BEGIN xyz-----',
    });
    expect(() => parseGitHubAppSecret(blob)).toThrow('process.exit(1)');
  });

  it('exits when private_key_pem lacks BEGIN marker', () => {
    const blob = JSON.stringify({
      app_id: '1',
      installation_id: '1',
      client_id: 'a',
      client_secret: 'b',
      private_key_pem: 'not-a-pem',
    });
    expect(() => parseGitHubAppSecret(blob)).toThrow('process.exit(1)');
  });

  it('forward-compat: extra field (webhook_secret) is allowed via .passthrough()', () => {
    const blob = JSON.stringify({
      app_id: '1000001',
      installation_id: '2000002',
      client_id: 'Iv23exampleclientid',
      client_secret: 'examplesecret',
      private_key_pem: '-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----\n',
      webhook_secret: 'extra-future-field',
    });
    const result = parseGitHubAppSecret(blob);
    expect(result.app_id).toBe('1000001');
    expect((result as Record<string, unknown>).webhook_secret).toBe('extra-future-field');
  });

  it('memoization: getGitHubAppSecret returns same reference across calls', () => {
    process.env.GITHUB_APP_SECRET = VALID_BLOB;
    const a = getGitHubAppSecret();
    const b = getGitHubAppSecret();
    expect(a).toBe(b);
  });

  it('memoization: _resetAppSecretCache forces re-parse', () => {
    process.env.GITHUB_APP_SECRET = VALID_BLOB;
    const a = getGitHubAppSecret();
    _resetAppSecretCache();
    const b = getGitHubAppSecret();
    expect(a).not.toBe(b);
    expect(a.app_id).toBe(b.app_id);
  });
});
