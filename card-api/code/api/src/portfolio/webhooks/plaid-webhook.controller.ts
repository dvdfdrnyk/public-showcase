import { Body, Controller, Logger, Post, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PortfolioService } from '../portfolio.service';
import { PlaidWebhookGuard } from './plaid-webhook.guard';
import { Public } from '../../auth/roles.decorator';

interface PlaidWebhookPayload {
  webhook_type: string;
  webhook_code: string;
  item_id: string;
  error?: { error_code?: string; error_message?: string } | null;
  // present on INVESTMENTS_DEFAULT_UPDATE
  new_holdings?: number;
  updated_holdings?: number;
}

@Controller('webhooks/plaid')
export class PlaidWebhookController {
  private readonly logger = new Logger(PlaidWebhookController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly portfolio: PortfolioService,
  ) {}

  // D-12 + D-21: webhook endpoint, gated by signature verification, not user JWT.
  // @Public() exempts it from the global BearerAuthGuard — Plaid (not a bearer
  // client) authenticates via the ES256 JWT signature checked by PlaidWebhookGuard.
  @Public()
  @UseGuards(PlaidWebhookGuard)
  @Post()
  async handle(@Body() payload: PlaidWebhookPayload) {
    this.logger.log(
      `webhook: type=${payload.webhook_type} code=${payload.webhook_code} item=${payload.item_id}`,
    );

    const item = await this.prisma.plaidItem.findUnique({
      where: { itemId: payload.item_id },
    });
    if (!item) {
      this.logger.warn(`webhook for unknown item=${payload.item_id} — ignoring`);
      return { ok: true };
    }

    // D-13: handle the four webhook codes 23-street cares about
    switch (payload.webhook_code) {
      case 'ITEM_LOGIN_REQUIRED':
        await this.prisma.plaidItem.update({
          where: { id: item.id },
          data: { status: 'login_required', errorCode: 'ITEM_LOGIN_REQUIRED' },
        });
        break;

      case 'PENDING_EXPIRATION':
        await this.prisma.plaidItem.update({
          where: { id: item.id },
          data: { status: 'pending_expiration' },
        });
        break;

      case 'ERROR':
        await this.prisma.plaidItem.update({
          where: { id: item.id },
          data: {
            status: 'error',
            errorCode: payload.error?.error_code ?? null,
            lastRefreshError: payload.error?.error_message ?? null,
          },
        });
        break;

      case 'DEFAULT_UPDATE':
      case 'HISTORICAL_UPDATE':
      case 'INITIAL_UPDATE':
        // Triggered by Plaid when investments holdings have changed
        // (Plaid uses webhook_type=INVESTMENTS_TRANSACTIONS or HOLDINGS to disambiguate)
        if (payload.webhook_type === 'HOLDINGS' || payload.webhook_type === 'INVESTMENTS_HOLDINGS') {
          await this.portfolio
            .refreshHoldings(item.userId, item.itemId)
            .catch((err) =>
              this.logger.error(`webhook-triggered refresh failed: ${err.message}`),
            );
        }
        break;

      default:
        this.logger.debug(`unhandled webhook_code=${payload.webhook_code}`);
    }
    return { ok: true };
  }
}
