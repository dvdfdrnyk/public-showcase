import nodemailer, { type Transporter } from 'nodemailer';
import type { EmailMessage, EmailTransport, TransportSendResult } from '../transport';
import { EMAIL_CONNECT_TIMEOUT_MS, EMAIL_SOCKET_TIMEOUT_MS } from '@/lib/outbound';

/**
 * Phase 14 Plan 14-02 Task 02-3. Local-dev SMTP transport (D-03).
 *
 * Lifted from the v1 inline nodemailer pattern that lived in `code/src/jobs/digest.ts`
 * (lines 34-44). When EMAIL_PROVIDER=smtp, this transport is selected.
 *
 * L-2: top-level import of nodemailer; conditional INSTANTIATION via the lazy
 * `getTransporter()` helper. No `require()` calls.
 */

let cached: Transporter | null = null;

function getTransporter(): Transporter {
  if (cached) return cached;
  if (!process.env.SMTP_HOST) {
    throw new Error(
      'EMAIL_PROVIDER=smtp requires SMTP_HOST env var. Set SMTP_HOST/PORT/USER/PASS in .env.local or switch EMAIL_PROVIDER=ses.',
    );
  }
  cached = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT ?? '587', 10),
    secure: process.env.SMTP_PORT === '465',
    // Off port 465, require STARTTLS: otherwise someone on the network path can
    // strip it and read SMTP_USER/SMTP_PASS and the mail.
    requireTLS: process.env.SMTP_PORT !== '465',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    // A slow or silent mail server can't hold a job open (lib/outbound.ts).
    connectionTimeout: EMAIL_CONNECT_TIMEOUT_MS,
    greetingTimeout: EMAIL_CONNECT_TIMEOUT_MS,
    socketTimeout: EMAIL_SOCKET_TIMEOUT_MS,
  });
  return cached;
}

export const smtpTransport: EmailTransport = {
  async send(msg: EmailMessage): Promise<TransportSendResult> {
    const result = await getTransporter().sendMail({
      from: msg.from,
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
      ...(msg.html ? { html: msg.html } : {}),
    });
    return { messageId: String(result.messageId) };
  },
};

/** Test-only helper: reset the singleton between tests. */
export function _resetSmtpTransportCache(): void {
  cached = null;
}
