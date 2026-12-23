import { Injectable, Logger } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { plainToInstance } from 'class-transformer';
import { validateSync, type ValidationError } from 'class-validator';
import { MAX_OWNERS } from './dto/owner.dto';
import { UpdateDealDto } from './dto/update-deal.dto';

/**
 * ApplicationParseService — the synchronous bridge from the NestJS api to the Python merchant-
 * application parser (app.parsing.application). It shells out to the parser's CLI envelope
 * (`python -m app.parsing.application <pdf>`), which prints ONE JSON object on stdout for BOTH
 * success (exit 0) and a structured parse failure (exit 1), and returns a typed result.
 *
 * Why a subprocess (not the DB-queue worker the statements use): an application is parsed
 * SYNCHRONOUSLY at upload so the three sensitive owner fields (ssn / dob / home address) can be
 * surfaced to the FE for in-SESSION use ONLY and then discarded — session-bound PII, never stored
 * at rest, never re-parsed on a later read (product decision 2026-06-27). The parse is pure
 * pdfplumber (text layer; no Java/OCR), so it is fast enough for the request path.
 *
 * Config (env, all optional — defaults derive from the api's working dir, the sibling `backend/`):
 *   SUS_BACKEND_DIR          the Python backend root (default <cwd>/../backend)
 *   SUS_PYTHON_BIN           the interpreter (default the backend venv python for the platform)
 *   SUS_APP_PARSE_TIMEOUT_MS subprocess timeout (default 30s)
 */

/** One owner's NON-sensitive fields as persisted into record_details.owners (the api shape). */
export interface ParsedOwnerNonSensitive {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  ownershipPct: number | null;
}

/** One owner's SENSITIVE fields — returned TRANSIENTLY for in-session use; NEVER persisted. */
export interface ParsedSensitiveOwner {
  ssn: string;
  dateOfBirth: string;
  homeAddress: string;
}

/** The non-sensitive record_details the parser produces (mirrors the api RecordDetails shape). */
export interface ParsedRecordDetails {
  owners: ParsedOwnerNonSensitive[];
  business?: Record<string, string>;
}

/** One owner as the FE form consumes it for in-session auto-fill — INCLUDES the sensitive three. */
export interface ParsedAutofillOwner {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  ownershipPct: number | null;
  ssn: string;
  dateOfBirth: string;
  homeAddress: string;
}

/** The FULL FE-shaped parsed record for in-session form auto-fill (business identity + owners). */
export interface ParsedAutofill {
  business: Record<string, string>;
  owners: ParsedAutofillOwner[];
}

/** The non-sensitive scalar Deal columns the application provides (override persistence on upload). */
export interface ParsedScalars {
  legalName?: string;
  dba?: string;
  ein?: string;
  naics?: string;
  entityType?: string;
  state?: string;
}

export interface ApplicationParseResult {
  ok: boolean;
  variantId?: string;
  /** Non-sensitive scalar Deal columns to OVERRIDE on the deal row. */
  scalars?: ParsedScalars;
  /** Non-sensitive fields to persist into deal.record_details. */
  recordDetails?: ParsedRecordDetails;
  /** Sensitive fields (ssn/dob/home), positionally aligned with recordDetails.owners. Transient. */
  sensitiveOwners?: ParsedSensitiveOwner[];
  /** The full FE-shaped record for in-session form auto-fill (incl. sensitive). Transient. */
  autofill?: ParsedAutofill;
  error?: { message: string; detail?: string };
}

@Injectable()
export class ApplicationParseService {
  private readonly logger = new Logger(ApplicationParseService.name);
  private readonly backendDir =
    process.env.SUS_BACKEND_DIR ?? join(process.cwd(), '..', 'backend');
  private readonly pythonBin =
    process.env.SUS_PYTHON_BIN ??
    join(
      this.backendDir,
      '.venv',
      process.platform === 'win32' ? 'Scripts' : 'bin',
      process.platform === 'win32' ? 'python.exe' : 'python',
    );
  private readonly timeoutMs = Number(process.env.SUS_APP_PARSE_TIMEOUT_MS ?? 30_000);

  /**
   * Parse one application PDF synchronously. NEVER rejects — a spawn/timeout/crash or a structured
   * parser failure both resolve to `{ ok: false, error }` so the caller can surface a soft
   * "needs attention" without failing the whole upload (the statement path's Needs-Attention analogue).
   *
   * The client only ever sees a short, fixed message: never the subprocess error text, the
   * interpreter or upload path, or the parser's stderr. The server log gets the failure KIND only
   * (exit code, signal, timeout), never stderr, which can quote the document's contents.
   */
  async parse(pdfPath: string): Promise<ApplicationParseResult> {
    return new Promise((resolve) => {
      execFile(
        this.pythonBin,
        ['-m', 'app.parsing.application', pdfPath],
        {
          cwd: this.backendDir,
          // The parser reads an untrusted PDF: it gets a minimal environment, never the API's
          // database URL or JWT secret.
          env: parserEnv(),
          timeout: this.timeoutMs,
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true,
        },
        (err, stdout) => {
          // The CLI prints a JSON envelope on stdout for BOTH outcomes; a nonzero exit (structured
          // failure) still carries parseable stdout, so parse stdout FIRST and only treat a missing/
          // unparseable stdout as an infra failure (spawn error / timeout / crash).
          const raw = (stdout || '').trim();
          if (raw) {
            try {
              resolve(this.shape(JSON.parse(raw) as Record<string, unknown>));
              return;
            } catch {
              /* fall through to the infra-failure branch */
            }
          }
          const e = err as (NodeJS.ErrnoException & { killed?: boolean; signal?: string }) | null;
          this.logger.warn(
            `application parse produced no envelope (code=${String(e?.code ?? 'none')}, ` +
              `signal=${String(e?.signal ?? 'none')}, killed=${String(Boolean(e?.killed))})`,
          );
          resolve({ ok: false, error: { message: APPLICATION_PARSER_UNAVAILABLE } });
        },
      );
    });
  }

  /** Shape the Python CLI envelope into the typed ApplicationParseResult. */
  private shape(env: Record<string, unknown>): ApplicationParseResult {
    if (env.ok) {
      const application = env.application as { metadata?: { variant_id?: string } } | undefined;
      const variant = application?.metadata?.variant_id;
      const clean = sanitizeParsedRecord(
        env.scalars as ParsedScalars | undefined,
        env.recordDetails as ParsedRecordDetails | undefined,
      );
      return {
        ok: true,
        variantId: typeof variant === 'string' ? variant.slice(0, 100) : undefined,
        scalars: clean.scalars,
        recordDetails: clean.recordDetails,
        sensitiveOwners: env.sensitiveOwners as ParsedSensitiveOwner[] | undefined,
        autofill: env.autofill as ParsedAutofill | undefined,
      };
    }
    // The parser's structured failure messages are fixed strings it owns (unreadable PDF, no text
    // layer, unknown form layout); anything else, and the free-text `detail`, stays server-side.
    const error = (env.error as { message?: unknown } | undefined) ?? {};
    const message =
      typeof error.message === 'string' && KNOWN_PARSER_MESSAGES.has(error.message)
        ? error.message
        : APPLICATION_PARSE_FAILED;
    return { ok: false, error: { message } };
  }
}

const APPLICATION_PARSER_UNAVAILABLE = 'The application parser is unavailable.';
const APPLICATION_PARSE_FAILED = 'The application could not be read.';

/** The fixed failure messages app.parsing.application raises (ApplicationParseError). */
const KNOWN_PARSER_MESSAGES = new Set([
  'unreadable application PDF',
  'no extractable text layer',
  'no matching variant',
]);

/** Environment variables the parser subprocess needs (interpreter, temp dirs, locale, Windows). */
const PARSER_ENV_KEYS = [
  'PATH',
  'HOME',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'TEMP',
  'TMP',
  'SYSTEMROOT',
  'SystemRoot',
  'WINDIR',
  'COMSPEC',
  'PATHEXT',
  'USERPROFILE',
  'LOCALAPPDATA',
  'APPDATA',
  'PYTHONIOENCODING',
  'PYTHONUTF8',
  'VIRTUAL_ENV',
];

/** A minimal child environment: an allowlist, so no secret in the API's env can reach the parser. */
export function parserEnv(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of PARSER_ENV_KEYS) {
    if (source[key] !== undefined) env[key] = source[key];
  }
  return env;
}

/**
 * Validate the parser's NON-sensitive output with the same rules as a Merchant Profile edit
 * (UpdateDealDto) before any of it is written to the deal. The application PDF is untrusted input:
 * a crafted form must not be able to store an oversized or malformed value, or an unexpected key.
 * Invalid fields are dropped; valid ones pass through unchanged.
 */
export function sanitizeParsedRecord(
  scalars: ParsedScalars | undefined,
  recordDetails: ParsedRecordDetails | undefined,
): { scalars?: ParsedScalars; recordDetails?: ParsedRecordDetails } {
  const candidate: Record<string, unknown> = {};
  if (scalars && typeof scalars === 'object') {
    for (const key of SCALAR_KEYS) {
      if (scalars[key] !== undefined) candidate[key] = scalars[key];
    }
  }
  const hasRecord = Boolean(recordDetails && typeof recordDetails === 'object');
  if (hasRecord) {
    if (recordDetails!.business && typeof recordDetails!.business === 'object') {
      candidate.business = { ...recordDetails!.business };
    }
    candidate.owners = Array.isArray(recordDetails!.owners)
      ? recordDetails!.owners.slice(0, MAX_OWNERS)
      : [];
  }

  const dto = plainToInstance(UpdateDealDto, candidate) as UpdateDealDto & Record<string, unknown>;
  const errors = validateSync(dto, { whitelist: true });
  for (const e of errors) dropInvalid(dto, e);

  const outScalars: ParsedScalars = {};
  for (const key of SCALAR_KEYS) {
    const v = dto[key];
    if (typeof v === 'string') outScalars[key] = v;
  }
  return {
    scalars: scalars ? outScalars : undefined,
    recordDetails: hasRecord
      ? {
          owners: (dto.owners ?? []).map((o) => ({
            firstName: o.firstName ?? '',
            lastName: o.lastName ?? '',
            email: o.email ?? '',
            phone: o.phone ?? '',
            ownershipPct: typeof o.ownershipPct === 'number' ? o.ownershipPct : null,
          })),
          ...(dto.business ? { business: { ...dto.business } as Record<string, string> } : {}),
        }
      : undefined,
  };
}

const SCALAR_KEYS = ['legalName', 'dba', 'ein', 'naics', 'entityType', 'state'] as const;

/** Remove the property a validation error points at (top level, business.<key>, owners[i].<key>). */
function dropInvalid(target: Record<string, unknown>, error: ValidationError): void {
  const child = target[error.property];
  if (error.children && error.children.length > 0 && child && typeof child === 'object') {
    for (const c of error.children) dropInvalid(child as Record<string, unknown>, c);
    return;
  }
  if (Array.isArray(target)) {
    target.splice(Number(error.property), 1, {});
    return;
  }
  delete target[error.property];
}
