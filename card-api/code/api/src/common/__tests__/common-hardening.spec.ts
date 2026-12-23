/**
 * Cross-cutting hardening: the correlation id echoed in headers and logs, the
 * pino redaction applied to every log line, and the refusal to start in
 * production on the local stack's published demo values.
 */
import { Writable } from 'stream';
import pino from 'pino';
import { resolveCorrelationId } from '../correlation-id';
import { CorrelationIdMiddleware } from '../middleware/correlation-id.middleware';
import { LOG_REDACT_CENSOR, LOG_REDACT_PATHS } from '../logging';
import { productionConfigProblems } from '../production-config';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('correlation id', () => {
  it('keeps a short, safe caller id', () => {
    expect(resolveCorrelationId('trace-123_abc.9:x')).toBe('trace-123_abc.9:x');
  });

  it('replaces anything unsafe with a fresh UUID', () => {
    for (const bad of ['a\r\nSet-Cookie: x=1', 'x'.repeat(129), 'has space', '', ['a', 'b'], undefined]) {
      expect(resolveCorrelationId(bad)).toMatch(UUID);
    }
  });

  it('the middleware echoes only the resolved id', () => {
    const headers: Record<string, string> = {};
    const req: any = { headers: { 'x-correlation-id': '<script>alert(1)</script>' } };
    const res: any = { setHeader: (k: string, v: string) => (headers[k] = v) };
    new CorrelationIdMiddleware().use(req, res, () => undefined);
    expect(headers['x-correlation-id']).toMatch(UUID);
    expect(req.correlationId).toBe(headers['x-correlation-id']);
  });
});

describe('log redaction', () => {
  function capture(obj: object): string {
    let out = '';
    const sink = new Writable({
      write(chunk, _enc, cb) {
        out += chunk.toString();
        cb();
      },
    });
    const logger = pino({ redact: { paths: LOG_REDACT_PATHS, censor: LOG_REDACT_CENSOR } }, sink);
    logger.info(obj, 'probe');
    return out;
  }

  it('censors the bearer token, cookies and the webhook signature in request logs', () => {
    const line = capture({
      req: {
        headers: {
          authorization: 'Bearer demo-token-devops',
          cookie: 'sid=abc',
          'plaid-verification': 'eyJhbGciOiJFUzI1NiJ9.e30.sig',
        },
      },
      res: { headers: { 'set-cookie': 'sid=abc' } },
    });
    expect(line).not.toContain('demo-token-devops');
    expect(line).not.toContain('sid=abc');
    expect(line).not.toContain('eyJhbGciOiJFUzI1NiJ9');
    expect(line).toContain(LOG_REDACT_CENSOR);
  });

  it('censors token and account fields at the top level and one level down', () => {
    const line = capture({
      accessToken: 'access-sandbox-top',
      item: { access_token: 'access-sandbox-nested', public_token: 'public-sandbox-nested' },
      acats: { accountNumber: '000123456789' },
      user: { email: 'someone@example.test' },
    });
    for (const secret of [
      'access-sandbox-top',
      'access-sandbox-nested',
      'public-sandbox-nested',
      '000123456789',
      'someone@example.test',
    ]) {
      expect(line).not.toContain(secret);
    }
  });
});

describe('production start refuses the demo configuration', () => {
  const composeEnv = {
    NODE_ENV: 'production',
    LOCAL_SECRET_ENCRYPTION_KEY: '0'.repeat(64),
    ACATS_AUTH_ENCRYPTION_KEY: '0'.repeat(64),
    DEV_ENDPOINTS_ENABLED: 'true',
    DEMO_BEARER_TOKENS: JSON.stringify({
      'demo-token-devops': { userId: 'demo-devops', role: 'devops' },
    }),
  };

  it('lists every demo value from the local compose file', () => {
    const problems = productionConfigProblems(composeEnv);
    expect(problems).toHaveLength(4);
    // Token values never appear in the message.
    expect(problems.join(' ')).not.toContain('demo-token-devops');
  });

  it('accepts real keys, private tokens and the dev routes off', () => {
    expect(
      productionConfigProblems({
        NODE_ENV: 'production',
        LOCAL_SECRET_ENCRYPTION_KEY: 'a1'.repeat(32),
        ACATS_AUTH_ENCRYPTION_KEY: 'b2'.repeat(32),
        DEMO_BEARER_TOKENS: JSON.stringify({ 'r4nd0m-0p4que': { userId: 'u', role: 'cardholder' } }),
      }),
    ).toEqual([]);
  });
});
