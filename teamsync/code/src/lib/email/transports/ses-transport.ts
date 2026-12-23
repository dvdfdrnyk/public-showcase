import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import type { EmailMessage, EmailTransport, TransportSendResult } from '../transport';
import { EMAIL_CONNECT_TIMEOUT_MS, EMAIL_SOCKET_TIMEOUT_MS } from '@/lib/outbound';

/**
 * Phase 14 Plan 14-02 Task 02-4. AWS SES transport (D-04 multipart + D-19 config set).
 *
 * Used when EMAIL_PROVIDER=ses (default in App Runner per Plan 14-03 env wiring).
 * Every send applies ConfigurationSetName=TeamSync-DefaultConfigurationSet, which
 * forwards bounce/complaint/delivery/send events to the SNS topic the Lambda subscribes to.
 *
 * L-2: top-level import; conditional INSTANTIATION via lazy getClient().
 */

const SES_CONFIG_SET = 'TeamSync-DefaultConfigurationSet';

let cached: SESClient | null = null;

function getClient(): SESClient {
  if (cached) return cached;
  cached = new SESClient({
    region: process.env.AWS_REGION ?? 'us-east-1',
    // A slow SES endpoint can't hold a job open (lib/outbound.ts).
    requestHandler: { connectionTimeout: EMAIL_CONNECT_TIMEOUT_MS, requestTimeout: EMAIL_SOCKET_TIMEOUT_MS },
    maxAttempts: 2,
  });
  return cached;
}

export const sesTransport: EmailTransport = {
  async send(msg: EmailMessage): Promise<TransportSendResult> {
    const command = new SendEmailCommand({
      Source: msg.from,
      ReplyToAddresses: [msg.from],
      Destination: { ToAddresses: [msg.to] },
      Message: {
        Subject: { Data: msg.subject, Charset: 'UTF-8' },
        Body: {
          Text: { Data: msg.text, Charset: 'UTF-8' },
          ...(msg.html ? { Html: { Data: msg.html, Charset: 'UTF-8' } } : {}),
        },
      },
      ConfigurationSetName: SES_CONFIG_SET,
    });

    const result = await getClient().send(command);

    if (!result.MessageId) {
      throw new Error('SES SendEmailCommand returned no MessageId');
    }
    return { messageId: result.MessageId };
  },
};

/** Test-only helper: reset the singleton between tests. */
export function _resetSesTransportCache(): void {
  cached = null;
}
