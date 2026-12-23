import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
  HttpStatus,
  PayloadTooLargeException,
} from '@nestjs/common';
import { MulterError } from 'multer';
import { promises as fs } from 'node:fs';
import { AllExceptionsFilter } from '../common/all-exceptions.filter';

/**
 * MulterExceptionFilter (Plan 10-06, Task 2, T-10-28 DoS guard), scoped to the upload route.
 *
 * Multer writes every file to disk BEFORE the handler runs, so any failure after that point
 * (a limit breach, a file that is not really a PDF, an unknown fileType, a cross-tenant deal id,
 * a database error) would otherwise leave the uploaded files orphaned on disk. This filter
 * therefore catches EVERYTHING thrown on the route and, first, deletes the request's stored
 * files. Then:
 *   - an upload-input failure (MulterError, BadRequestException, PayloadTooLargeException) is
 *     normalized to a 422 (validation_failed) with a stable code and a safe message;
 *   - anything else (the cross-tenant 403, a DTO 422, an internal error) is handed to the
 *     global AllExceptionsFilter unchanged, so it keeps its status and sanitized body.
 * No raw error/stack is leaked.
 */
@Catch()
export class MulterExceptionFilter implements ExceptionFilter {
  private readonly fallback = new AllExceptionsFilter();

  async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
    const req = host.switchToHttp().getRequest<{ files?: unknown }>();
    await removeUploadedFiles(req.files);

    if (
      exception instanceof MulterError ||
      exception instanceof BadRequestException ||
      exception instanceof PayloadTooLargeException
    ) {
      const res = host.switchToHttp().getResponse();
      res.status(HttpStatus.UNPROCESSABLE_ENTITY).json({
        error: 'validation_failed',
        code: 'validation_failed',
        message: 'The upload failed validation.',
      });
      return;
    }
    this.fallback.catch(exception, host);
  }
}

/** Best-effort removal of the files Multer stored for this request (array or field map). */
export async function removeUploadedFiles(files: unknown): Promise<void> {
  const list: Array<{ path?: unknown }> = Array.isArray(files)
    ? files
    : files && typeof files === 'object'
      ? Object.values(files as Record<string, Array<{ path?: unknown }>>).flat()
      : [];
  await Promise.all(
    list.map(async (f) => {
      if (typeof f?.path !== 'string') return;
      try {
        await fs.unlink(f.path);
      } catch {
        // Already gone (Multer removes partial files on its own errors): nothing to do.
      }
    }),
  );
}
