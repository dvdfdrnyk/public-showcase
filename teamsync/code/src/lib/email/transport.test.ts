import { describe, it, expect, vi, beforeEach } from 'vitest';

// vi.mock factories must be self-contained (hoisted above module imports).
// Define sentinel objects inside the factory and re-export them via the mocked module.
vi.mock('./transports/smtp-transport', () => ({
  smtpTransport: { send: vi.fn(async () => ({ messageId: 'smtp-id' })) },
}));
vi.mock('./transports/ses-transport', () => ({
  sesTransport: { send: vi.fn(async () => ({ messageId: 'ses-id' })) },
}));

import { getTransport, _resetTransportCache } from './transport';
import { smtpTransport } from './transports/smtp-transport';
import { sesTransport } from './transports/ses-transport';

const SMTP_SENTINEL = smtpTransport;
const SES_SENTINEL = sesTransport;

describe('getTransport factory', () => {
  beforeEach(() => {
    _resetTransportCache();
    delete process.env.EMAIL_PROVIDER;
  });

  it('returns smtp transport when EMAIL_PROVIDER=smtp', () => {
    process.env.EMAIL_PROVIDER = 'smtp';
    const t = getTransport();
    expect(t).toBe(SMTP_SENTINEL);
  });

  it('returns ses transport when EMAIL_PROVIDER=ses', () => {
    process.env.EMAIL_PROVIDER = 'ses';
    const t = getTransport();
    expect(t).toBe(SES_SENTINEL);
  });

  it('caches across calls (same instance reference)', () => {
    process.env.EMAIL_PROVIDER = 'ses';
    const a = getTransport();
    const b = getTransport();
    expect(a).toBe(b);
  });

  it('throws on unknown EMAIL_PROVIDER', () => {
    process.env.EMAIL_PROVIDER = 'invalid';
    expect(() => getTransport()).toThrow(/Unknown EMAIL_PROVIDER/);
  });

  it('_resetTransportCache clears the singleton — subsequent call returns NEW provider', () => {
    process.env.EMAIL_PROVIDER = 'smtp';
    expect(getTransport()).toBe(SMTP_SENTINEL);

    _resetTransportCache();
    process.env.EMAIL_PROVIDER = 'ses';
    expect(getTransport()).toBe(SES_SENTINEL);
  });

  it('defaults to smtp when EMAIL_PROVIDER unset', () => {
    delete process.env.EMAIL_PROVIDER;
    const t = getTransport();
    expect(t).toBe(SMTP_SENTINEL);
  });
});
