// plaid-call.ts: one wrapper for every Plaid call the API makes on a request.
//
// A Plaid SDK error is an HTTP client error that holds the whole request: the
// PLAID-CLIENT-ID and PLAID-SECRET headers and the body it sent (an access_token
// or public_token). It must never reach a log or a response as it is, so a
// failure is logged as safeError()'s summary only (Plaid's status and error code)
// and rethrown as an HTTP error the safe-error filter turns into a generic body:
//
//   - Plaid rejected the request (a 4xx, for example INVALID_ACCESS_TOKEN): 400,
//     the caller sent a token or input Plaid won't accept.
//   - Anything else (Plaid down, a 5xx, a network error): 502.
//
// The local stand-in's errors carry the same shape (status 400 and a Plaid-style
// error code), so they map the same way.

import { BadGatewayException, BadRequestException, Logger } from '@nestjs/common';
import { safeError } from '../common/safe-error';

const logger = new Logger('Plaid');

export async function callPlaid<T>(operation: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    const { type, status, upstreamCode } = safeError(err);
    logger.warn({ operation, status, upstreamCode, type }, 'Plaid call failed');
    if (status !== undefined && status >= 400 && status < 500) {
      throw new BadRequestException(`Plaid rejected the ${operation} request`);
    }
    throw new BadGatewayException('Plaid did not complete the request');
  }
}
