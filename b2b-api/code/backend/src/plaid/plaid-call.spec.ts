// plaid-call.spec.ts: Plaid failures become 400 or 502, and nothing secret from
// the SDK's error (the request headers with the Plaid credentials, the token in
// the request body) reaches a log line or a response.

import {
  BadGatewayException,
  BadRequestException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
} from '@nestjs/common';
import type { PlaidApi } from 'plaid';
import { callPlaid } from './plaid-call';
import { IngestService } from './ingest.service';
import { PlaidStandInClient } from './plaid-standin.client';
import { AllExceptionsFilter } from '../common/all-exceptions.filter';
import { safeError } from '../common/safe-error';

const SECRET = 'plaid-secret-value-0123456789';
const CLIENT_ID = 'plaid-client-id-abcdef';
const ACCESS_TOKEN = 'access-sandbox-0000-1111-2222';

/** Shaped like the Plaid SDK's (axios) error: it carries the request it sent. */
function sdkError(status: number | undefined): Error {
  return Object.assign(new Error(status ? `Request failed with status code ${status}` : 'socket hang up'), {
    name: 'AxiosError',
    code: status ? 'ERR_BAD_REQUEST' : 'ECONNRESET',
    config: {
      headers: { 'PLAID-CLIENT-ID': CLIENT_ID, 'PLAID-SECRET': SECRET },
      data: JSON.stringify({ access_token: ACCESS_TOKEN }),
    },
    request: { _header: `POST /investments/holdings/get\r\nPLAID-SECRET: ${SECRET}\r\n` },
    ...(status
      ? { response: { status, data: { error_type: 'INVALID_INPUT', error_code: 'INVALID_ACCESS_TOKEN' } } }
      : {}),
  });
}

function captureLogs(): { text: () => string; restore: () => void } {
  const spies = (['log', 'warn', 'error', 'debug'] as const).map((m) =>
    jest.spyOn(Logger.prototype, m).mockImplementation(() => undefined),
  );
  return {
    text: () => JSON.stringify(spies.map((s) => s.mock.calls)),
    restore: () => spies.forEach((s) => s.mockRestore()),
  };
}

describe('callPlaid (Plaid error mapping, no secrets logged)', () => {
  it('a Plaid 4xx becomes a 400 and the log holds only its status and error code', async () => {
    const logs = captureLogs();
    try {
      await expect(callPlaid('holdings', () => Promise.reject(sdkError(400)))).rejects.toBeInstanceOf(
        BadRequestException,
      );
      const text = logs.text();
      expect(text).toContain('INVALID_ACCESS_TOKEN');
      for (const secret of [SECRET, CLIENT_ID, ACCESS_TOKEN]) expect(text).not.toContain(secret);
    } finally {
      logs.restore();
    }
  });

  it('a Plaid 5xx or a network error becomes a 502', async () => {
    const logs = captureLogs();
    try {
      await expect(callPlaid('holdings', () => Promise.reject(sdkError(503)))).rejects.toBeInstanceOf(
        BadGatewayException,
      );
      await expect(callPlaid('holdings', () => Promise.reject(sdkError(undefined)))).rejects.toBeInstanceOf(
        BadGatewayException,
      );
      expect(logs.text()).not.toContain(SECRET);
    } finally {
      logs.restore();
    }
  });

  it('Mode C with a token the stand-in does not know is a 400, not a 500', async () => {
    const logs = captureLogs();
    try {
      const ingest = new IngestService(new PlaidStandInClient() as unknown as PlaidApi);
      await expect(ingest.fromAccessToken('access-standin-unknown')).rejects.toBeInstanceOf(BadRequestException);
      await expect(ingest.exchange('public-standin-unknown')).rejects.toBeInstanceOf(BadRequestException);
    } finally {
      logs.restore();
    }
  });
});

describe('safeError and the exception filter log no request internals', () => {
  it('safeError keeps the type, message, codes and stack, and drops the request', () => {
    const out = safeError(sdkError(400));
    expect(out).toMatchObject({ type: 'AxiosError', status: 400, upstreamCode: 'INVALID_ACCESS_TOKEN' });
    const text = JSON.stringify(out);
    for (const secret of [SECRET, CLIENT_ID, ACCESS_TOKEN]) expect(text).not.toContain(secret);
  });

  it('an unexpected error carrying credentials is logged without them and answered with a generic 500', () => {
    const logs = captureLogs();
    try {
      let status = 0;
      let body: unknown;
      const res = {
        status: (s: number) => ((status = s), res),
        json: (b: unknown) => ((body = b), res),
      };
      const host = { switchToHttp: () => ({ getResponse: () => res }) } as unknown as ArgumentsHost;
      new AllExceptionsFilter().catch(sdkError(400), host);

      expect(status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
      const text = logs.text() + JSON.stringify(body);
      for (const secret of [SECRET, CLIENT_ID, ACCESS_TOKEN]) expect(text).not.toContain(secret);
    } finally {
      logs.restore();
    }
  });
});
