import { getTransport, type EmailMessage } from './transport';
import { getTemplate } from './templates/loader';
// lib/quota (not lib/rate-limit): no Next.js import, since server.ts loads
// this module through the job scheduler before Next.js is ready.
import { consumeQuota } from '@/lib/quota';

/** Logs keep the domain and first letter only: addresses are personal data. */
export function maskEmail(address: string): string {
  const at = address.lastIndexOf('@');
  if (at < 1) return '***';
  return `${address[0]}***${address.slice(at)}`;
}

/**
 * Phase 14 Plan 14-02 Task 02-6. Centralized email gate per PATTERNS Pattern 1.
 *
 * `sendEmail()` is the ONLY way to send mail in team-sync; direct nodemailer
 * or @aws-sdk/client-ses imports anywhere else are anti-pattern. Plan 14-05
 * migrates digest.ts onto this gate.
 *
 * Return: { messageId } on success; null on any failure (template missing,
 * render exception, transport failure). Callers MUST handle null per D-20.
 */

export interface SendEmailInput {
  template: string;
  vars: Record<string, unknown>;
  to: string;
  from?: string;
  subject?: string;
}

const DEFAULT_FROM = 'noreply@teamsync.example.com';

function deriveSubject(template: string, vars: Record<string, unknown>): string {
  if (template === 'digest') {
    const date = (vars.date as string | undefined) ?? 'yesterday';
    return `Your team-sync digest for ${date}`;
  }
  return `team-sync — ${template}`;
}

export async function sendEmail(input: SendEmailInput): Promise<{ messageId: string } | null> {
  const { template, vars, to } = input;
  const from = input.from ?? process.env.EMAIL_FROM ?? DEFAULT_FROM;
  const subject = input.subject ?? deriveSubject(template, vars);

  const compiled = getTemplate(template);
  if (!compiled) {
    console.error(`[email] Template not found: ${template}; skipping send to ${maskEmail(to)}`);
    return null;
  }

  let text: string;
  let html: string;
  try {
    text = compiled.text(vars);
    html = compiled.html(vars);
  } catch (err) {
    console.error(
      `[email] Template render failed for ${template} → ${maskEmail(to)}:`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }

  const msg: EmailMessage = { from, to, subject, text, html };

  // Daily cap per recipient (lib/rate-limit.ts): a job fired again and again,
  // or a loop, can't flood anyone's inbox.
  if (!(await consumeQuota('emailPerRecipient', to.trim().toLowerCase()))) {
    console.warn(`[email] Daily email limit reached for ${maskEmail(to)}; ${template} not sent`);
    return null;
  }

  try {
    const result = await getTransport().send(msg);
    console.log(`[email] Sent ${template} → ${maskEmail(to)} (messageId=${result.messageId})`);
    return { messageId: result.messageId };
  } catch (err) {
    console.error(
      `[email] Transport send failed for ${template} → ${maskEmail(to)}:`,
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}
