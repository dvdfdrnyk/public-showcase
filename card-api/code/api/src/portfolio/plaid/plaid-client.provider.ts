import { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Configuration, PlaidApi, PlaidEnvironments } from 'plaid';
import { PlaidStandInClient } from './plaid-standin.client';

export const PLAID_CLIENT = Symbol('PLAID_CLIENT');

export const plaidClientProvider: Provider = {
  provide: PLAID_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService): PlaidApi => {
    // Portfolio copy: PLAID_MODE=standin uses the local stand-in (no network,
    // no credentials). Any other value builds the real Plaid client.
    if (config.get<string>('PLAID_MODE') === 'standin') {
      return new PlaidStandInClient() as unknown as PlaidApi;
    }
    const env = (config.get<string>('PLAID_ENV') ?? 'sandbox') as keyof typeof PlaidEnvironments;
    const clientId = config.get<string>('PLAID_CLIENT_ID');
    const secret = config.get<string>('PLAID_SANDBOX_SECRET');
    if (!clientId || !secret) {
      throw new Error(
        'PLAID_CLIENT_ID and PLAID_SANDBOX_SECRET must be set — see .env.example',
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
