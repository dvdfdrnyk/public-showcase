// all-exceptions.filter.ts — the global safe-error filter (Plan 10-04, T-10-17).
//
// Reimplemented standalone from the b2b-api analog (D-04 — no import). Replaces the
// Wave-0 (10-01) stub. SECURITY: NO error response may leak a stack trace, an
// internal id, raw input, or an internal message. Every thrown error is mapped to a
// sanitized `{error, code, message}` body with the right HTTP status:
//
//   - HttpException        -> its status + a stable machine `code` + a SAFE message.
//                            class-validator 422 / Forbidden 403 / Unauthorized 401
//                            keep their status; the body is normalized + sanitized.
//   - any other (unexpected) -> 500 `{error, code:'internal_error', message:'An
//                            unexpected error occurred', correlationId}`. The full
//                            error is logged SERVER-SIDE (pino, redacted); the
//                            original message + stack NEVER reach the client.
//
// Wired as the global filter in main.ts (10-01 bootstrap order: helmet -> body cap
// -> THIS filter -> ValidationPipe(422) -> CORS -> shutdown hooks).

import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';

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
    case HttpStatus.CONFLICT:
      return 'conflict';
    case HttpStatus.PAYLOAD_TOO_LARGE:
      return 'payload_too_large';
    case HttpStatus.UNSUPPORTED_MEDIA_TYPE:
      return 'unsupported_media_type';
    case HttpStatus.UNPROCESSABLE_ENTITY:
      return 'validation_failed';
    case HttpStatus.TOO_MANY_REQUESTS:
      return 'rate_limited';
    default:
      return 'internal_error';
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
    case 'conflict':
      // A resubmission-window lock is the SUS 409 (req 10/11): the lender was sent this
      // merchant within the window and is locked. The exact unlock date is surfaced on the
      // matches view (the dup-guard's match-time surface), not leaked in this generic message.
      return 'This action conflicts with the current state of the resource.';
    case 'payload_too_large':
      return 'The request payload is too large.';
    case 'unsupported_media_type':
      return 'The request body format is not supported.';
    case 'validation_failed':
      return 'The request failed validation.';
    case 'rate_limited':
      return 'Rate limit exceeded.';
    default:
      return 'An unexpected error occurred.';
  }
}

/**
 * The 4xx status of an Express body-parser error, or null. Those errors are http-errors objects
 * (`expose: true`, a numeric `status`, a `type` such as `entity.too.large`), not HttpExceptions.
 */
function bodyParserClientStatus(exception: unknown): number | null {
  if (typeof exception !== 'object' || exception === null) return null;
  const e = exception as { status?: unknown; statusCode?: unknown; expose?: unknown; type?: unknown };
  const status = typeof e.status === 'number' ? e.status : e.statusCode;
  if (
    e.expose === true &&
    typeof e.type === 'string' &&
    typeof status === 'number' &&
    status >= 400 &&
    status < 500
  ) {
    return status;
  }
  return null;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();

      // A 500-class HttpException (e.g. InternalServerErrorException) is still an
      // INTERNAL error: it must not surface its raw message and it gets a
      // correlationId, exactly like an unexpected throw. Fall through to the
      // internal-error path below for any >=500 status.
      if (status < HttpStatus.INTERNAL_SERVER_ERROR) {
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
    }

    // A client-error from the Express body parser (http-errors: an oversize body -> 413, malformed
    // JSON -> 400, an unsupported charset -> 415) is the CALLER's fault, not an internal error.
    // It keeps its 4xx status with the generic safe message for that status; the parser's own
    // message (which can quote the input) is never returned.
    const clientStatus = bodyParserClientStatus(exception);
    if (clientStatus !== null) {
      const code = codeForStatus(clientStatus);
      const body: SafeErrorBody = { error: code, code, message: safeMessage(code) };
      res.status(clientStatus).json(body);
      return;
    }

    // Unexpected/internal (an unhandled throw OR a >=500 HttpException): log the
    // FULL error server-side (redacted by pino) and return a generic 500 with a
    // correlation id. The original message + stack are NEVER in the response body.
    const correlationId = randomUUID();
    this.logger.error(
      { correlationId, err: exception },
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

  /**
   * Extract a generic validation message from a class-validator HttpException
   * WITHOUT leaking internals. The ValidationPipe response is `{message: string |
   * string[]}` of field-level constraints — safe to surface (no stack, no ids),
   * collapsed to a single line.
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
