// Wave-0 anchor — turned GREEN by Plan 06 (safe-error exception filter).
// See 09-VALIDATION.md test map (Req 14, T-09-22). The exhaustive assertions live
// in all-exceptions.filter.spec.ts; this anchor proves the no-leak + 403/422/500
// contract at the test-map path.

import {
  ArgumentsHost,
  ForbiddenException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter';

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
    switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({}) }),
  } as unknown as ArgumentsHost;
  return { host, captured: () => ({ status, body }) };
}

describe('safe errors (no internal leak) [Plan 06]', () => {
  const filter = new AllExceptionsFilter();

  it('no stack trace / internal id leaked in any error response', () => {
    const { host, captured } = mockHost();
    const leak = 'internal-id-xyz at /app/src/secret.ts:42';
    filter.catch(new Error(leak), host);
    const { body } = captured();
    expect(body.stack).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(leak);
  });

  it('403/422/500 return generic structured {error,code,message}', () => {
    for (const [exc, expected] of [
      [new ForbiddenException(), { status: HttpStatus.FORBIDDEN, code: 'forbidden' }],
      [
        new HttpException({ message: ['bad field'] }, HttpStatus.UNPROCESSABLE_ENTITY),
        { status: HttpStatus.UNPROCESSABLE_ENTITY, code: 'validation_failed' },
      ],
      [new Error('boom'), { status: HttpStatus.INTERNAL_SERVER_ERROR, code: 'internal_error' }],
    ] as const) {
      const { host, captured } = mockHost();
      filter.catch(exc, host);
      const { status, body } = captured();
      expect(status).toBe(expected.status);
      expect(body.code).toBe(expected.code);
      expect(body.error).toBeDefined();
      expect(typeof body.message).toBe('string');
    }
  });
});
