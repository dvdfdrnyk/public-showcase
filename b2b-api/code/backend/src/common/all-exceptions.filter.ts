// all-exceptions.filter.ts — the global safe-error filter (Req 14, T-09-22).
//
// SECURITY (CISO §3.2, anti-pattern #4): NO error response may leak a stack trace,
// an internal id, raw input, a model feature, or a raw score. Every thrown error is
// mapped to a sanitized `{error, code, message}` body with the right HTTP status.
//
//   - HttpException        → its status + a stable machine `code` + a SAFE message.
//                            class-validator 422 / Forbidden 403 / rate-limited 429
//                            keep their status; the body is normalized + sanitized.
//   - any other (unexpected) → 500 `{error, code:'internal_error', message:'An
//                            unexpected error occurred', correlationId}`. The full
//                            error is logged SERVER-SIDE (pino, redacted); the
//                            original message + stack NEVER reach the client.
//
// Denied portfolios are NOT this filter's concern — the FIELD_TIERS serializer gates
// reason_codes to the full tier (D-29); this filter only sanitizes thrown errors.

import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { safeError } from './safe-error';

/** The sanitized error body returned for every error (consistent across modes). */
export interface SafeErrorBody {
  error: string;
  code: string;
  message: string;
  /** Present on 500s so an operator can correlate to the server-side log. */
  correlationId?: string;
}

/** Map an HTTP status to a stable machine code (never derived from the error text). */
function codeForStatus(status: number): string {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return 'bad_request';
    case HttpStatus.UNAUTHORIZED:
      return 'unauthorized';
    case HttpStatus.FORBIDDEN:
      return 'forbidden';
    case HttpStatus.NOT_FOUND:
      return 'not_found';
    case HttpStatus.PAYLOAD_TOO_LARGE:
      return 'payload_too_large';
    case HttpStatus.UNPROCESSABLE_ENTITY:
      return 'validation_failed';
    case HttpStatus.TOO_MANY_REQUESTS:
      return 'rate_limited';
    case HttpStatus.CONFLICT:
      return 'conflict';
    case HttpStatus.BAD_GATEWAY:
      return 'upstream_error';
    default:
      // Any other 4xx is still the caller's error, never an internal one.
      return status >= 400 && status < 500 ? 'bad_request' : 'internal_error';
  }
}

/** A generic, internals-free human message keyed off the machine code. */
function safeMessage(code: string): string {
  switch (code) {
    case 'bad_request':
      return 'The request was invalid.';
    case 'unauthorized':
      return 'Authentication is required.';
    case 'forbidden':
      return 'You do not have access to this resource.';
    case 'not_found':
      return 'The requested resource was not found.';
    case 'payload_too_large':
      return 'The request payload is too large.';
    case 'validation_failed':
      return 'The request failed validation.';
    case 'rate_limited':
      return 'Rate limit exceeded.';
    case 'conflict':
      return 'The request conflicts with the current state of the resource.';
    case 'upstream_error':
      return 'An upstream service did not complete the request.';
    default:
      return 'An unexpected error occurred.';
  }
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code = codeForStatus(status);

      // For validation (422) we MAY surface field-level messages (no internals),
      // but never the raw exception object / any stack. Everything else uses the
      // generic safe message keyed off the code.
      const body: SafeErrorBody = {
        error: code,
        code,
        message:
          code === 'validation_failed'
            ? this.validationMessage(exception)
            : safeMessage(code),
      };
      res.status(status).json(body);
      return;
    }

    // A client error raised before Nest's handlers run: the JSON body parser's
    // 413 for a body over the cap, its 400 for an unparseable body, a 415 for an
    // unsupported encoding. These are http-errors objects, not HttpExceptions;
    // they carry a 4xx status and expose: true. Answer with that status and the
    // generic message for it (never the parser's own text).
    const clientStatus = this.clientErrorStatus(exception);
    if (clientStatus !== undefined) {
      const code = codeForStatus(clientStatus);
      res.status(clientStatus).json({ error: code, code, message: safeMessage(code) });
      return;
    }

    // Unexpected/internal: log the error server-side and return a generic 500
    // with a correlation id. The original message + stack are NEVER placed in
    // the response body. The log gets safeError()'s summary (type, message,
    // stack, codes), never the raw object, which can carry a failed request's
    // headers and body (an upstream client error holds its credentials).
    const correlationId = randomUUID();
    this.logger.error(
      { correlationId, err: safeError(exception) },
      'unhandled exception (sanitized to client)',
    );
    const body: SafeErrorBody = {
      error: 'internal_error',
      code: 'internal_error',
      message: safeMessage('internal_error'),
      correlationId,
    };
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json(body);
  }

  /** The 4xx status of an exposable client error (http-errors), or undefined. */
  private clientErrorStatus(exception: unknown): number | undefined {
    if (!exception || typeof exception !== 'object') return undefined;
    const e = exception as { status?: unknown; statusCode?: unknown; expose?: unknown };
    const status = typeof e.status === 'number' ? e.status : e.statusCode;
    if (typeof status !== 'number' || status < 400 || status > 499) return undefined;
    return e.expose === true ? status : undefined;
  }

  /**
   * Extract a generic validation message from a class-validator HttpException
   * WITHOUT leaking internals. The ValidationPipe response is `{message: string |
   * string[]}` of field-level constraints — safe to surface (no stack, no ids),
   * but collapsed to a single line.
   */
  private validationMessage(exception: HttpException): string {
    const resp = exception.getResponse();
    if (typeof resp === 'object' && resp !== null && 'message' in resp) {
      const m = (resp as { message: unknown }).message;
      if (Array.isArray(m)) return m.join('; ');
      if (typeof m === 'string') return m;
    }
    return safeMessage('validation_failed');
  }
}
