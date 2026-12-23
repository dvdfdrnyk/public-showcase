import { IsIn } from 'class-validator';

/**
 * UploadFilesDto — the per-request multipart metadata for a deal-file upload
 * (Plan 10-06, Task 2, req 4). The actual files arrive on the multipart body
 * (handled by the Multer FileInterceptor); this DTO validates the accompanying
 * `fileType` form field so every uploaded artifact is tagged by a KNOWN type. An
 * unknown fileType is rejected as a 422 by the global ValidationPipe.
 */

/** The deal-file types the intake surface understands (req 4). */
export const DEAL_FILE_TYPES = [
  'statement',
  'application',
  'voided_check',
  'consent',
] as const;
export type DealFileType = (typeof DEAL_FILE_TYPES)[number];

export class UploadFilesDto {
  @IsIn(DEAL_FILE_TYPES, {
    message: `fileType must be one of ${DEAL_FILE_TYPES.join(', ')}`,
  })
  fileType!: DealFileType;
}
