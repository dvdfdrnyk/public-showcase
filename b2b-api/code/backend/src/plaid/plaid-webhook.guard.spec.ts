// plaid-webhook.guard.spec.ts: the Mode B webhook guard: every verification
// failure is a 401 (never a 500), and a JWT is accepted once (replay).
//
// jose is ESM-only and stubbed for Jest (jest.config.ts), so its three calls are
// mocked here per test; what is under test is the guard's own control flow: the
// error mapping, the body-hash check and the replay record. The stand-in's real
// ES256 signing and the guard's real jose verification run end to end in the
// walkthrough (CI), where a signed webhook computes and a forged one gets 401.

import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { createHash } from 'node:crypto';
import * as jose from 'jose';
import type { PlaidApi } from 'plaid';
import { PlaidWebhookGuard } from './plaid-webhook.guard';

jest.mock('jose', () => ({
  decodeProtectedHeader: jest.fn(),
  importJWK: jest.fn(),
  jwtVerify: jest.fn(),
}));

const decodeProtectedHeader = jose.decodeProtectedHeader as unknown as jest.Mock;
const importJWK = jose.importJWK as unknown as jest.Mock;
const jwtVerify = jose.jwtVerify as unknown as jest.Mock;

const BODY = Buffer.from('{"webhook_type":"LINK","webhook_code":"SESSION_FINISHED"}');
const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

function ctx(token: string | undefined, rawBody: Buffer | undefined = BODY): ExecutionContext {
  const req = { headers: token ? { 'plaid-verification': token } : {}, rawBody };
  return { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
}

function plaid(keyGet: jest.Mock = jest.fn(async () => ({ data: { key: { kty: 'EC' } } }))): PlaidApi {
  return { webhookVerificationKeyGet: keyGet } as unknown as PlaidApi;
}

describe('PlaidWebhookGuard (signature, errors, replay)', () => {
  beforeEach(() => {
    decodeProtectedHeader.mockReset().mockReturnValue({ alg: 'ES256', kid: 'kid-1' });
    importJWK.mockReset().mockResolvedValue('public-key');
    jwtVerify.mockReset().mockResolvedValue({ payload: { request_body_sha256: sha256(BODY) } });
  });

  it('accepts a verified webhook whose body hash matches', async () => {
    await expect(new PlaidWebhookGuard(plaid()).canActivate(ctx('jwt-1'))).resolves.toBe(true);
    expect(jwtVerify).toHaveBeenCalledWith('jwt-1', 'public-key', expect.objectContaining({ algorithms: ['ES256'] }));
  });

  it('a missing header is a 401', async () => {
    await expect(new PlaidWebhookGuard(plaid()).canActivate(ctx(undefined))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('a malformed JWT is a 401, not a 500', async () => {
    decodeProtectedHeader.mockImplementation(() => {
      throw new TypeError('Invalid Token or Protected Header formatting');
    });
    await expect(new PlaidWebhookGuard(plaid()).canActivate(ctx('garbage'))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('an alg other than ES256 is a 401', async () => {
    decodeProtectedHeader.mockReturnValue({ alg: 'HS256', kid: 'kid-1' });
    await expect(new PlaidWebhookGuard(plaid()).canActivate(ctx('jwt'))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("an unknown key id (Plaid's key lookup fails) is a 401", async () => {
    const keyGet = jest.fn(async () => {
      throw Object.assign(new Error('Request failed with status code 400'), {
        response: { status: 400, data: { error_code: 'INVALID_WEBHOOK_VERIFICATION_KEY_ID' } },
      });
    });
    await expect(new PlaidWebhookGuard(plaid(keyGet)).canActivate(ctx('jwt'))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('a bad signature or an expired token is a 401', async () => {
    jwtVerify.mockRejectedValue(Object.assign(new Error('signature verification failed'), { name: 'JWSSignatureVerificationFailed' }));
    await expect(new PlaidWebhookGuard(plaid()).canActivate(ctx('jwt'))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    jwtVerify.mockRejectedValue(Object.assign(new Error('"iat" claim timestamp check failed'), { name: 'JWTExpired' }));
    await expect(new PlaidWebhookGuard(plaid()).canActivate(ctx('jwt'))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('a body that does not match the signed hash is a 401', async () => {
    const guard = new PlaidWebhookGuard(plaid());
    await expect(guard.canActivate(ctx('jwt', Buffer.from('{"tampered":true}')))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('a replay of an accepted JWT is a 401; a fresh delivery of the same body passes', async () => {
    const guard = new PlaidWebhookGuard(plaid());
    await expect(guard.canActivate(ctx('jwt-a'))).resolves.toBe(true);
    await expect(guard.canActivate(ctx('jwt-a'))).rejects.toBeInstanceOf(UnauthorizedException);
    // Plaid signs each delivery afresh (new iat → new JWT): its retries are not replays.
    await expect(guard.canActivate(ctx('jwt-b'))).resolves.toBe(true);
  });

  it('a JWT that failed verification is not recorded, so it cannot block a later valid one', async () => {
    const guard = new PlaidWebhookGuard(plaid());
    await expect(guard.canActivate(ctx('jwt-c', Buffer.from('{"tampered":true}')))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(guard.canActivate(ctx('jwt-c'))).resolves.toBe(true);
  });
});
