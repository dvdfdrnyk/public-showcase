// log-redaction.spec.ts: a pino logger with the app's redaction config writes
// no credential that travels in a header (API key, dashboard session, Plaid's
// webhook JWT, cookie) and none of the secret-named fields.

import pino from 'pino';
import { Writable } from 'node:stream';
import { LOG_REDACT_CENSOR, LOG_REDACT_PATHS } from './log-redaction';

function capture(): { logger: pino.Logger; output: () => string } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, done) {
      chunks.push(String(chunk));
      done();
    },
  });
  const logger = pino({ redact: { paths: LOG_REDACT_PATHS, censor: LOG_REDACT_CENSOR } }, stream);
  return { logger, output: () => chunks.join('') };
}

describe('log redaction', () => {
  it('censors the credential headers of a logged request', () => {
    const { logger, output } = capture();
    logger.info({
      req: {
        method: 'GET',
        url: '/subscriber/keys',
        headers: {
          authorization: 'Bearer sk_sandbox_SECRET-KEY-BODY',
          'x-subscriber-session': 'acct.1700000000000.SESSION-SIGNATURE',
          'plaid-verification': 'eyJ.WEBHOOK-JWT.sig',
          cookie: 'sid=COOKIE-VALUE',
          'user-agent': 'jest',
        },
      },
    });
    const text = output();
    for (const secret of ['SECRET-KEY-BODY', 'SESSION-SIGNATURE', 'WEBHOOK-JWT', 'COOKIE-VALUE']) {
      expect(text).not.toContain(secret);
    }
    expect(text).toContain(LOG_REDACT_CENSOR);
    expect(text).toContain('jest'); // other headers are kept
  });

  it('censors secret-named fields one level down', () => {
    const { logger, output } = capture();
    logger.info({
      body: { accessToken: 'access-sandbox-TOKEN', public_token: 'public-sandbox-TOKEN', secret: 'S3CRET' },
    });
    const text = output();
    for (const secret of ['access-sandbox-TOKEN', 'public-sandbox-TOKEN', 'S3CRET']) {
      expect(text).not.toContain(secret);
    }
  });
});
