import { Injectable } from '@nestjs/common';
import { cleanText } from './pdf';

/**
 * EmailBodyService — the addressed-but-UNSENT email body builder (Plan 10-13, req 11).
 *
 * THIS DOES NOT SEND. It only ASSEMBLES the artifact: the recipient list (addressed to the
 * real lender), a subject, and a declarative body. The send path (review.service.send)
 * persists this body verbatim on the SendRecord; Phase 10 transmits NOTHING (no SMTP /
 * email-API call anywhere — that boundary is the load-bearing SPEC constraint; real email
 * send is Phase 11).
 *
 * RECIPIENT ADDRESSING: the Lender model carries no email column in Phase 10 (a real
 * sending identity / lender contact directory is Phase 11). The recipient is a DETERMINISTIC
 * desk address derived from the lender name (slug + a stable SUS desk-domain suffix) so the
 * artifact is "addressed to the real lender" and reproducible for the per-send record without
 * a schema change. The lender name appears in the body itself.
 *
 * VOICE (req 14): declarative copy, ASCII-clean, with no exclamation mark, no em/en dash, and
 * no emoji (the same discipline as the Python summary sheet + the application PDF).
 */

/** The internal SUS lender-desk address domain (a Phase 10 convention; real identity is Ph11). */
const LENDER_DESK_DOMAIN = 'lenders.sus.local';

export interface EmailBodyInput {
  deal: { legalName: string; dba?: string | null };
  lender: { name: string };
}

export interface EmailBody {
  recipients: string[];
  subject: string;
  body: string;
}

@Injectable()
export class EmailBodyService {
  /**
   * Derive the deterministic lender desk address from the lender name: lowercased, the name
   * slugged to a safe local-part, then the SUS desk domain. Empty / non-alphanumeric names
   * fall back to a stable `lender` local-part so an address is always produced.
   */
  static recipientFor(lenderName: string): string {
    const slug = cleanText(lenderName)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return `${slug || 'lender'}@${LENDER_DESK_DOMAIN}`;
  }

  /**
   * Build the addressed (but UNSENT) email body for a deal -> lender. Returns the recipient
   * list, subject, and body. Pure + deterministic (no timestamps / no IO) so an identical
   * deal/lender produces an identical artifact.
   */
  buildEmailBody(input: EmailBodyInput): EmailBody {
    const lenderName = cleanText(input.lender.name);
    const legalName = cleanText(input.deal.legalName);
    const dba = input.deal.dba ? cleanText(input.deal.dba) : '';
    const merchant = dba ? `${legalName} (DBA ${dba})` : legalName;

    const recipients = [EmailBodyService.recipientFor(input.lender.name)];
    const subject = cleanText(`Submission for ${merchant}`);
    const body = cleanText(
      [
        `Hello ${lenderName} team,`,
        '',
        `Please find the attached submission package for ${merchant}.`,
        'The package contains the application cover sheet, the merchant bank statements, and the scrub summary sheet.',
        'We are submitting this merchant for your review and look forward to your response.',
        '',
        'Regards,',
        'The submission desk',
      ].join('\n'),
    );

    return { recipients, subject, body };
  }
}
