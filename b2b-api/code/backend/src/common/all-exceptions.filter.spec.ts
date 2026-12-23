// all-exceptions.filter.spec.ts — the global safe-error filter (Plan 06 Task 3;
// Req 14, T-09-22). No stack / internal-id / original-message leak.

import {
  ArgumentsHost,
  ForbiddenException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter';

/** Build a mock ArgumentsHost whose response captures status() + json(). */
function mockHost(): { host: ArgumentsHost; captured: () => { status: number; body: any } } {
  let status = 0;
  let body: any = null;
  const res = {
    status: (s: number) => {
      status = s;
      return res;
    },
    json: (b: any) => {
      body = b;
      return res;
    },
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => res,
      getRequest: () => ({}),
    }),
  } as unknown as ArgumentsHost;
  return { host, captured: () => ({ status, body }) };
}

describe('AllExceptionsFilter (safe errors, no leak)', () => {
  const filter = new AllExceptionsFilter();

  it('maps an unexpected Error to 500 with NO stack and NOT the original message', () => {
    const { host, captured } = mockHost();
    const secret = 'DB connection string postgres://user:pw@host leaked';
    filter.catch(new Error(secret), host);

    const { status, body } = captured();
    expect(status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(body.code).toBe('internal_error');
    expect(body.error).toBe('internal_error');
    expect(body.message).toBe('An unexpected error occurred.');
    expect(body.correlationId).toBeDefined();

    // No stack field, and the original (sensitive) message must not appear anywhere.
    expect(body.stack).toBeUndefined();
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain('postgres://');
  });

  it('maps a ForbiddenException to 403 with code "forbidden"', () => {
    const { host, captured } = mockHost();
    filter.catch(new ForbiddenException(), host);
    const { status, body } = captured();
    expect(status).toBe(HttpStatus.FORBIDDEN);
    expect(body.code).toBe('forbidden');
    expect(body.message).toBe('You do not have access to this resource.');
    expect(body.stack).toBeUndefined();
  });

  it('maps a validation HttpException (422) to a generic validation_failed body', () => {
    const { host, captured } = mockHost();
    const exc = new HttpException(
      { statusCode: 422, message: ['subject_ref must be an opaque token'], error: 'Unprocessable Entity' },
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
    filter.catch(exc, host);
    const { status, body } = captured();
    expect(status).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(body.code).toBe('validation_failed');
    // Field-level message is allowed (no internals) but no stack/id.
    expect(typeof body.message).toBe('string');
    expect(body.stack).toBeUndefined();
  });

  it('never leaks an internal id from a thrown error message in any body field', () => {
    const { host, captured } = mockHost();
    const internalId = 'report-uuid-abc-123-internal';
    filter.catch(new Error(`row not found: ${internalId}`), host);
    const { body } = captured();
    expect(JSON.stringify(body)).not.toContain(internalId);
  });

  // The JSON body parser raises http-errors objects (a 4xx status, expose: true),
  // not HttpExceptions: a body over the 256 KB cap must be a 413, not a 500.
  it("maps the body parser's 413 to payload_too_large, without its own text", () => {
    const { host, captured } = mockHost();
    const tooLarge = Object.assign(new Error('request entity too large: limit 262144'), {
      name: 'PayloadTooLargeError',
      status: 413,
      statusCode: 413,
      expose: true,
      type: 'entity.too.large',
    });
    filter.catch(tooLarge, host);
    const { status, body } = captured();
    expect(status).toBe(HttpStatus.PAYLOAD_TOO_LARGE);
    expect(body.code).toBe('payload_too_large');
    expect(JSON.stringify(body)).not.toContain('262144');
  });

  it('keeps a 5xx-flagged or non-exposed error a generic 500', () => {
    const { host, captured } = mockHost();
    filter.catch(Object.assign(new Error('pool exhausted'), { status: 503, expose: false }), host);
    expect(captured().status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    const second = mockHost();
    filter.catch(Object.assign(new Error('hidden'), { status: 404, expose: false }), second.host);
    expect(second.captured().status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
  });

  it('labels a 409 as conflict and any other 4xx as bad_request, never internal_error', () => {
    const { host, captured } = mockHost();
    filter.catch(new HttpException('cap reached', HttpStatus.CONFLICT), host);
    expect(captured().body.code).toBe('conflict');
    const second = mockHost();
    filter.catch(new HttpException('gone', HttpStatus.GONE), second.host);
    expect(second.captured().body.code).toBe('bad_request');
  });
});
