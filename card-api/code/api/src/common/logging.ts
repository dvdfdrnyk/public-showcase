/**
 * pino redaction for every request log and every structured log call.
 *
 * Request logs carry the request and response headers: the bearer token, any
 * cookie and the Plaid webhook signature are censored there. Structured log
 * objects are censored on the field names that hold secrets or personal data,
 * at the top level and one level down (pino paths do not recurse; the code
 * logs flat objects, and token values are never passed to a logger at all).
 */
const SECRET_FIELDS = [
  'password',
  'email',
  'ssn',
  'accountNumber',
  'account_number',
  'creditCardNumber',
  'accessToken',
  'access_token',
  'publicToken',
  'public_token',
  'secret',
];

export const LOG_REDACT_PATHS: string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["plaid-verification"]',
  'res.headers["set-cookie"]',
  ...SECRET_FIELDS,
  ...SECRET_FIELDS.map((f) => `*.${f}`),
];

export const LOG_REDACT_CENSOR = '[REDACTED]';
