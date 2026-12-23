/**
 * PlaidWebhookGuard: the only thing between the unauthenticated webhook route
 * and the item status / holdings refresh it triggers.
 *
 * jose is ESM-only and stubbed for Jest (test/__mocks__/jose.ts), so its three
 * calls are mocked here: the signature check itself is jose's, and what is
 * tested is the guard's own logic around it. The body hash is computed for
 * real, on the raw bytes.
 */
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'crypto';

jest.mock('jose', () => ({
  decodeProtectedHeader: jest.fn(),
  importJWK: jest.fn(),
  jwtVerify: jest.fn(),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const jose = require('jose') as {
  decodeProtectedHeader: jest.Mock;
  importJWK: jest.Mock;
  jwtVerify: jest.Mock;
};
import { PlaidWebhookGuard } from './plaid-webhook.guard';

const BODY = Buffer.from('{"webhook_type":"HOLDINGS","webhook_code":"DEFAULT_UPDATE","item_id":"item-1"}');
const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

function ctx(headers: Record<string, string | undefined>, rawBody: Buffer | undefined = BODY) {
  return {
    switchToHttp: () => ({ getRequest: () => ({ headers, rawBody }) }),
  } as unknown as ExecutionContext;
}

describe('PlaidWebhookGuard', () => {
  let plaid: { webhookVerificationKeyGet: jest.Mock };
  let guard: PlaidWebhookGuard;

  beforeEach(() => {
    jest.resetAllMocks();
    plaid = {
      webhookVerificationKeyGet: jest.fn(async () => ({
        data: { key: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y', expired_at: null } },
      })),
    };
    guard = new PlaidWebhookGuard(plaid as any);
    jose.decodeProtectedHeader.mockReturnValue({ alg: 'ES256', kid: 'kid-1' });
    jose.importJWK.mockResolvedValue({ type: 'public' });
    jose.jwtVerify.mockResolvedValue({ payload: { request_body_sha256: sha256(BODY) } });
  });

  const good = () => ctx({ 'plaid-verification': 'header.payload.sig' });

  it('accepts a verified token whose body hash matches the raw body', async () => {
    await expect(guard.canActivate(good())).resolves.toBe(true);
    expect(jose.jwtVerify).toHaveBeenCalledWith(
      'header.payload.sig',
      expect.anything(),
      expect.objectContaining({ algorithms: ['ES256'], maxTokenAge: '5 minutes' }),
    );
  });

  it('rejects a missing header', async () => {
    await expect(guard.canActivate(ctx({}))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a body that differs from the one signed', async () => {
    const tampered = Buffer.from(BODY.toString().replace('item-1', 'item-2'));
    await expect(
      guard.canActivate(ctx({ 'plaid-verification': 't' }, tampered)),
    ).rejects.toThrow('body hash mismatch');
  });

  it('rejects a claim that is not a SHA-256 hex digest', async () => {
    jose.jwtVerify.mockResolvedValue({ payload: { request_body_sha256: 'zz' } });
    await expect(guard.canActivate(good())).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects any algorithm but ES256 before looking up a key', async () => {
    jose.decodeProtectedHeader.mockReturnValue({ alg: 'HS256', kid: 'kid-1' });
    await expect(guard.canActivate(good())).rejects.toBeInstanceOf(UnauthorizedException);
    expect(plaid.webhookVerificationKeyGet).not.toHaveBeenCalled();
  });

  it('answers 401, not 500, for a malformed token', async () => {
    jose.decodeProtectedHeader.mockImplementation(() => {
      throw new Error('Invalid Token or Protected Header formatting');
    });
    await expect(guard.canActivate(good())).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('answers 401, not 500, for a bad signature or an expired token', async () => {
    jose.jwtVerify.mockRejectedValue(new Error('signature verification failed'));
    await expect(guard.canActivate(good())).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('answers 401, not 500, when the key lookup fails', async () => {
    plaid.webhookVerificationKeyGet.mockRejectedValue(new Error('INVALID_KEY_ID'));
    await expect(guard.canActivate(good())).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('refuses a key Plaid has marked expired', async () => {
    plaid.webhookVerificationKeyGet.mockResolvedValue({
      data: { key: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y', expired_at: 1700000000 } },
    });
    await expect(guard.canActivate(good())).rejects.toThrow('expired');
    expect(jose.jwtVerify).not.toHaveBeenCalled();
  });

  it('caches a key by kid', async () => {
    await guard.canActivate(good());
    await guard.canActivate(good());
    expect(plaid.webhookVerificationKeyGet).toHaveBeenCalledTimes(1);
  });
});
