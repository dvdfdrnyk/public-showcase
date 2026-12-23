import { Logger, Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Configuration, PlaidApi, PlaidEnvironments } from 'plaid';
import { PlaidStandInClient } from './plaid-standin.client';

/**
 * PLAID_CLIENT — the shared sandbox PlaidApi DI token (Plan 09, Modes B/C).
 *
 * Production-shape code, SANDBOX keys (09-CONTEXT.md): Plaid runs against the
 * sandbox basePath. The factory mirrors apps/api's plaid-client.provider.ts
 * (Phase 8) so the b2b backend reuses the same ConfigService-driven credential
 * resolution. If PLAID_CLIENT_ID / PLAID_SECRET are unset the factory still
 * returns a client (the key-gated smoke describe.skip's; the demo must NOT
 * hard-depend on live Plaid) — a live call simply 400s without creds.
 */
export const PLAID_CLIENT = Symbol('PLAID_CLIENT');

export const plaidClientProvider: Provider = {
  provide: PLAID_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService): PlaidApi => {
    // Portfolio copy: PLAID_MODE=standin uses the local stand-in (no network,
    // no credentials). Any other value builds the real Plaid client.
    if (config.get<string>('PLAID_MODE') === 'standin') {
      new Logger('Plaid').warn(
        'PLAID_MODE=standin: Plaid calls are answered by a local stand-in with sample ' +
          'portfolios. No request leaves this machine.',
      );
      return new PlaidStandInClient() as unknown as PlaidApi;
    }
    const env = (config.get<string>('PLAID_ENV') ?? 'sandbox') as keyof typeof PlaidEnvironments;
    // Reuse the Phase 8 sandbox creds. PLAID_SECRET is the canonical b2b name;
    // fall back to PLAID_SANDBOX_SECRET (the apps/api name) so a single sandbox
    // secret in the shared env works for both apps.
    const clientId = config.get<string>('PLAID_CLIENT_ID') ?? '';
    const secret =
      config.get<string>('PLAID_SECRET') ?? config.get<string>('PLAID_SANDBOX_SECRET') ?? '';
    // IN-03 (09-REVIEW): in production, fail FAST at boot if creds are missing
    // rather than deferring a misconfiguration to a runtime 400 deep in a
    // webhook/ingest path. The demo (non-production) still builds a client with
    // empty creds so it does not hard-depend on live Plaid.
    if (process.env.NODE_ENV === 'production' && (!clientId || !secret)) {
      throw new Error(
        'PLAID_CLIENT_ID and PLAID_SECRET (or PLAID_SANDBOX_SECRET) are required in production',
      );
    }
    const configuration = new Configuration({
      basePath: PlaidEnvironments[env] ?? PlaidEnvironments.sandbox,
      baseOptions: {
        headers: {
          'PLAID-CLIENT-ID': clientId,
          'PLAID-SECRET': secret,
          'Plaid-Version': '2020-09-14',
        },
      },
    });
    return new PlaidApi(configuration);
  },
};
