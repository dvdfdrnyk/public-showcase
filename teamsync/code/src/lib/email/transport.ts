import { smtpTransport } from './transports/smtp-transport';
import { sesTransport } from './transports/ses-transport';
import { assertNotDemo } from '@/lib/demo';

/**
 * Phase 14 Plan 14-02 Task 02-5. Transport factory + shared interfaces (L-2).
 *
 * L-2 fold-in: top-level ES imports for BOTH transports; switch on EMAIL_PROVIDER
 * at call time. NO require() calls. The unused transport's module load cost
 * (~50KB) is acceptable for ESM cleanliness.
 *
 * Future refactor (out of scope for v2.0): use dynamic import() if a serverless
 * context needs to avoid loading both SDKs.
 */

export interface EmailMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface TransportSendResult {
  messageId: string;
}

export interface EmailTransport {
  send(msg: EmailMessage): Promise<TransportSendResult>;
}

let cached: EmailTransport | null = null;

export function getTransport(): EmailTransport {
  // Demo kill-switch: no mail ever leaves the machine in demo mode (sendEmail
  // catches this and returns null, like any transport failure).
  assertNotDemo('Email');
  if (cached) return cached;
  const provider = (process.env.EMAIL_PROVIDER ?? 'smtp').toLowerCase();
  switch (provider) {
    case 'ses':
      cached = sesTransport;
      break;
    case 'smtp':
      cached = smtpTransport;
      break;
    default:
      throw new Error(`Unknown EMAIL_PROVIDER: ${provider} (expected "ses" or "smtp")`);
  }
  return cached;
}

/** Test-only helper: reset the singleton between provider switches. */
export function _resetTransportCache(): void {
  cached = null;
}
