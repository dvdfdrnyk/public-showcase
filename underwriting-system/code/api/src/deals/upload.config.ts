import { randomUUID } from 'node:crypto';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { open, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { BadRequestException } from '@nestjs/common';
import { diskStorage } from 'multer';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';

/**
 * upload.config.ts — the SUS multi-file upload policy (Plan 10-06, Task 2 —
 * T-10-28 DoS, T-10-29 path traversal).
 *
 * STRUCTURAL upload controls (Phase 10 internal-testing fidelity; encryption-at-
 * rest + signed URLs are explicitly Phase 11 — do NOT build them here):
 *   - ONLY application/pdf is accepted (the consent artifact is a signed PDF too).
 *     A non-PDF is rejected; the controller maps the rejection to a 422.
 *   - An env-driven per-request file-count cap (SUS_MAX_FILES, default 20) bounds
 *     an upload bomb -> 422 (T-10-28). A per-file size cap (SUS_MAX_FILE_BYTES,
 *     default 25MB) bounds an oversized file.
 *   - The stored path is SERVER-ASSIGNED: a uuid filename under a per-org/per-deal
 *     dir. The client filename is NEVER used to build the path (T-10-29 path
 *     traversal); the original name is preserved only as DealFile.originalName.
 */

/** Per-request file-count cap (env-driven). An over-cap upload -> LIMIT_FILE_COUNT -> 422. */
export const SUS_MAX_FILES = Number(process.env.SUS_MAX_FILES ?? 20);

/**
 * Read the file-count cap at CALL TIME (not module-eval) so the value reflects the
 * current SUS_MAX_FILES env. The controller uses this as the authoritative
 * request-time DoS guard; the Multer `limits.files` option below is fixed at
 * decorator-eval and is the secondary streaming-level guard. Default 20.
 */
export function currentMaxFiles(): number {
  return Number(process.env.SUS_MAX_FILES ?? 20);
}

/** Per-file byte cap (env-driven; default 25MB). An oversized file -> LIMIT_FILE_SIZE. */
export const SUS_MAX_FILE_BYTES = Number(
  process.env.SUS_MAX_FILE_BYTES ?? 25 * 1024 * 1024,
);

/** The local uploads root (gitignored in Ph10). Env-overridable. */
export const SUS_UPLOAD_ROOT =
  process.env.SUS_UPLOAD_DIR ?? join(tmpdir(), 'sus-uploads');

const PDF_MIME = 'application/pdf';

/** PDF readers accept the `%PDF-` header anywhere in the first 1024 bytes (ISO 32000 practice). */
const PDF_HEADER = Buffer.from('%PDF-', 'latin1');
const PDF_HEADER_WINDOW = 1024;

/**
 * Content sniffing for a stored upload. The Multer fileFilter only sees the client-declared
 * Content-Type, which anyone can set, so after the file lands the controller confirms the bytes
 * really are a PDF before anything records, parses or queues it.
 */
export async function hasPdfHeader(path: string): Promise<boolean> {
  const handle = await open(path, 'r');
  try {
    const buf = Buffer.alloc(PDF_HEADER_WINDOW);
    const { bytesRead } = await handle.read(buf, 0, PDF_HEADER_WINDOW, 0);
    return buf.subarray(0, bytesRead).includes(PDF_HEADER);
  } finally {
    await handle.close();
  }
}

/**
 * True when `candidate` resolves to a location INSIDE `root`. Used before deleting a stored file
 * so a path read from the database can never point a delete outside the uploads root.
 */
export function isInsideRoot(root: string, candidate: string): boolean {
  const rel = relative(resolve(root), resolve(candidate));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

/**
 * Build the per-request Multer options. SUS_MAX_FILES is read at call time (not
 * module-eval) so a test can set the cap before the interceptor is constructed.
 *
 * The destination is a SERVER-ASSIGNED per-org/per-deal dir; the stored filename
 * is a uuid + sanitized extension (NEVER the client filename — path-traversal
 * mitigation, T-10-29). The fileFilter rejects anything but application/pdf.
 */
export function buildUploadOptions(): MulterOptions {
  return {
    storage: diskStorage({
      destination: (req, _file, cb) => {
        // orgId comes from the verified JWT principal (JwtAuthGuard attached it),
        // never the client body/URL. dealId is the route param.
        const orgId = (req as { user?: { orgId?: string } }).user?.orgId ?? 'unknown-org';
        const dealId = (req as { params?: { id?: string } }).params?.id ?? 'unknown-deal';
        // Sanitize the path segments to a safe charset so a crafted orgId/dealId
        // can never traverse out of the uploads root.
        const safeOrg = orgId.replace(/[^a-zA-Z0-9_-]/g, '_');
        const safeDeal = dealId.replace(/[^a-zA-Z0-9_-]/g, '_');
        const dir = join(SUS_UPLOAD_ROOT, safeOrg, safeDeal);
        try {
          mkdirSync(dir, { recursive: true });
          cb(null, dir);
        } catch (err) {
          cb(err as Error, dir);
        }
      },
      filename: (_req, _file, cb) => {
        // Server-assigned name: a uuid with a fixed .pdf extension. The client
        // filename is preserved only as DealFile.originalName, never on disk.
        cb(null, `${randomUUID()}.pdf`);
      },
    }),
    limits: {
      files: currentMaxFiles(),
      fileSize: SUS_MAX_FILE_BYTES,
      // The only non-file field is `fileType`: bound the text fields so a crafted multipart body
      // cannot spend memory or CPU on field names and values.
      fields: 5,
      fieldNameSize: 100,
      fieldSize: 1024,
      parts: currentMaxFiles() + 5,
    },
    fileFilter: (_req, file, cb) => {
      if (file.mimetype !== PDF_MIME) {
        // A non-PDF is rejected; surfaced as a 422 by the controller's error map.
        cb(new BadRequestException('only application/pdf files are accepted'), false);
        return;
      }
      cb(null, true);
    },
  };
}

/**
 * Remove a stored upload from disk. Best-effort (a file already gone is fine) and confined to the
 * uploads root, so a path read from the database can never aim a delete anywhere else.
 */
export async function removeStoredFile(path: string | null | undefined): Promise<void> {
  if (!path || !isInsideRoot(SUS_UPLOAD_ROOT, path)) return;
  try {
    await unlink(path);
  } catch {
    // Already removed: nothing to do.
  }
}
