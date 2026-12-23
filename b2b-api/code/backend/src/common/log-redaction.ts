// The paths pino censors in every log line (app.module.ts LoggerModule).
//
// The credentials that travel in headers: the API key (Authorization), the
// dashboard's session token, Plaid's signed webhook JWT, and cookies. Plus the
// field names that would carry a secret or personal data if an object holding
// one were ever logged. Errors are logged through safeError() (safe-error.ts),
// which never passes the raw object, so these are the second line, not the first.

export const LOG_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-subscriber-session"]',
  'req.headers["plaid-verification"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.email',
  '*.ssn',
  '*.secret',
  '*.apiKey',
  '*.accessToken',
  '*.access_token',
  '*.public_token',
  '*.sessionToken',
];

export const LOG_REDACT_CENSOR = '[REDACTED]';
