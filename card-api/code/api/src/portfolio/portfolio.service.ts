import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CountryCode,
  PlaidApi,
  Products,
  type AccountBase,
  type Holding,
  type InvestmentAccount,
  type Security as PlaidSecurity,
} from 'plaid';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { PLAID_CLIENT } from './plaid/plaid-client.provider';
import { PlaidSecretsService } from './secrets/plaid-secrets.service';
import { encrypt } from './crypto/aes-gcm';

export interface PortfolioSummary {
  userId: string;
  totalValue: number;
  cashValue: number;
  securitiesValue: number;
  itemCount: number;
  activeItemCount: number;
  lastRefreshedAt: Date | null;
}

// Phase 08 resume: normalized snapshot of a Plaid account's identity + balance,
// captured from `investmentsHoldingsGet` accounts[] at exchange/refresh time and
// persisted on PlaidItem.accountsSnapshot. Read (investment-filtered) by GET
// /portfolio/accounts so the connected view shows the REAL brokerage account
// (e.g. "Plaid IRA •••• 5555") instead of the pre-seeded mock identity.
export interface AccountSnapshot {
  accountId: string;
  name: string | null;
  officialName: string | null;
  mask: string | null;
  type: string;
  subtype: string | null;
  currentBalance: number | null;
  availableBalance: number | null;
  isoCurrencyCode: string | null;
}

@Injectable()
export class PortfolioService {
  private readonly logger = new Logger(PortfolioService.name);

  constructor(
    @Inject(PLAID_CLIENT) private readonly plaid: PlaidApi,
    private readonly prisma: PrismaService,
    private readonly secrets: PlaidSecretsService,
    private readonly config: ConfigService,
  ) {}

  // D-16: POST /portfolio/link-token — mints a link_token for the browser SDK
  async createLinkToken(userId: string): Promise<{ linkToken: string; expiration: string }> {
    const webhookUrl = this.config.get<string>('PLAID_WEBHOOK_URL');
    // investments_auth is separately billable + gated; only request it if the
    // Plaid account has it enabled (set PLAID_ADDITIONAL_PRODUCTS=investments_auth).
    const additional = (this.config.get<string>('PLAID_ADDITIONAL_PRODUCTS') ?? '')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean) as Products[];
    const response = await this.plaid.linkTokenCreate({
      user: { client_user_id: userId },
      client_name: '23-street (local-mvp)',
      products: [Products.Investments],
      ...(additional.length ? { additional_consented_products: additional } : {}),
      country_codes: (this.config.get<string>('PLAID_COUNTRY_CODES') ?? 'US')
        .split(',')
        .map((c) => c.trim() as CountryCode),
      language: this.config.get<string>('PLAID_LANGUAGE') ?? 'en',
      webhook: webhookUrl || undefined,
      // Redirect-mode OAuth (production-grade for real brokerages — 08 sweep
      // 2026-05-29): when PLAID_REDIRECT_URI is set AND registered as an allowed
      // redirect URI in the Plaid dashboard, Plaid returns to the app with
      // ?oauth_state_id=... and PlaidConnect completes the flow via
      // receivedRedirectUri. UNSET (default) → popup-mode OAuth (no redirect),
      // so this is zero-regression until explicitly enabled.
      ...((this.config.get<string>('PLAID_REDIRECT_URI') ?? '').trim()
        ? { redirect_uri: (this.config.get<string>('PLAID_REDIRECT_URI') as string).trim() }
        : {}),
    });
    return {
      linkToken: response.data.link_token,
      expiration: response.data.expiration,
    };
  }

  // D-16: POST /portfolio/exchange-token — public_token -> access_token, capture ACATS auth
  //
  // Req 13 / T-08-25 (08-08): the exchange is ALL-OR-NOTHING. The item-create +
  // initial holdings ingest are wrapped in a SINGLE prisma.$transaction so a
  // cancelled/failed Plaid call — or a failure anywhere along the chain
  // (token exchange, holdings fetch, holdings persist) — leaves NO `plaidItem`
  // row and NO partial portfolio/holdings state. Previously the `plaidItem`
  // upsert committed on its own line and a later `refreshHoldings` failure left
  // an orphaned item row (the gap `plaid-cancel.spec.ts` asserts against).
  //
  // What stays OUTSIDE the tx (by design, all pre-persist / best-effort):
  //   - Plaid network calls (exchange / itemGet / institutionsGetById /
  //     investmentsHoldingsGet) — a Plaid failure throws BEFORE the tx opens, so
  //     nothing is persisted (the cancel/failed-exchange path).
  //   - access-token storage (secrets vault, not Postgres — invalidated on failure).
  //   - ACATS pre-auth capture — best-effort, never blocks/rolls back the link.
  async exchangePublicToken(
    userId: string,
    publicToken: string,
  ): Promise<{ itemId: string; institutionName: string | null }> {
    // ── All Plaid round-trips happen BEFORE any DB write. A cancelled or failed
    //    exchange throws here and never reaches the transaction → zero rows. ──
    const exchange = await this.plaid.itemPublicTokenExchange({ public_token: publicToken });
    const accessToken = exchange.data.access_token;
    const itemId = exchange.data.item_id;

    // Resolve institution metadata
    const itemResp = await this.plaid.itemGet({ access_token: accessToken });
    const institutionId = itemResp.data.item.institution_id ?? null;
    let institutionName: string | null = null;
    if (institutionId) {
      const inst = await this.plaid.institutionsGetById({
        institution_id: institutionId,
        country_codes: [CountryCode.Us],
      });
      institutionName = inst.data.institution.name;
    }

    // Fetch the initial holdings BEFORE the tx so a holdings-fetch failure also
    // aborts pre-persist (no orphan item). securities upsert is idempotent and
    // FK-referenced by holdings, so it lands first (outside the holdings tx).
    const holdingsResp = await this.plaid.investmentsHoldingsGet({ access_token: accessToken });
    const { holdings, securities, accounts } = holdingsResp.data;
    const securityIdMap = await this.upsertSecurities(securities);
    const accountsSnapshot = this.toAccountSnapshot(accounts ?? []);

    // Store the access token in the (non-Postgres) secrets vault. If the
    // transaction below throws, invalidate it so a failed exchange leaves no
    // dangling credential either.
    await this.secrets.putAccessToken(userId, itemId, accessToken);

    try {
      await this.prisma.$transaction(async (tx) => {
        const item = await tx.plaidItem.upsert({
          where: { itemId },
          create: {
            userId,
            itemId,
            institutionId: institutionId ?? undefined,
            institutionName: institutionName ?? undefined,
            status: 'active',
            accountsSnapshot: accountsSnapshot as unknown as Prisma.InputJsonValue,
          },
          update: {
            status: 'active',
            errorCode: null,
            lastRefreshError: null,
            accountsSnapshot: accountsSnapshot as unknown as Prisma.InputJsonValue,
          },
        });

        await tx.portfolioHolding.deleteMany({ where: { plaidItemId: item.id } });
        if (holdings.length) {
          await tx.portfolioHolding.createMany({
            data: holdings.map((h: Holding) => ({
              userId,
              plaidItemId: item.id,
              plaidAccountId: h.account_id,
              securityId: securityIdMap.get(h.security_id)!,
              quantity: h.quantity ?? 0,
              institutionValue: h.institution_value ?? null,
              institutionPrice: h.institution_price ?? null,
              costBasis: h.cost_basis ?? null,
              vestedQuantity: h.vested_quantity ?? null,
              isoCurrencyCode: h.iso_currency_code ?? h.unofficial_currency_code ?? null,
              priceAsOf: h.institution_price_as_of
                ? new Date(h.institution_price_as_of)
                : null,
            })),
          });
        }
        await tx.plaidItem.update({
          where: { id: item.id },
          data: { lastRefreshedAt: new Date(), lastRefreshError: null },
        });
      });
    } catch (err) {
      // All-or-nothing: the tx rolled back (no item / no holdings). Invalidate
      // the just-stored access token so the failed exchange truly persisted
      // nothing, then rethrow so the caller sees the failure (no silent partial).
      await this.secrets.invalidate(userId, itemId).catch(() => undefined);
      throw err;
    }

    // D-14: capture ACATS pre-auth at link time. Best-effort, POST-commit —
    // a failure here must NOT roll back the successfully-linked item.
    await this.captureAcatsAuth(userId, itemId, accessToken).catch((err) =>
      this.logger.warn(`ACATS auth capture failed for item=${itemId}: ${err.message}`),
    );

    return { itemId, institutionName };
  }

  // D-05 + D-27: transactional delete + insert refresh
  //
  // Phase 5.1 D-04: callers can pass `options.afterPersistInTx` to land
  // additional work inside the SAME prisma.$transaction as the holdings
  // refresh (e.g. EligibilityService.evaluate(userId, trigger, tx) so the
  // eligibility_evaluations row commits-or-rolls-back with the holdings).
  // Existing callers that pass no options object retain byte-equivalent
  // behavior.
  async refreshHoldings(
    userId: string,
    itemId: string,
    options: {
      afterPersistInTx?: (tx: Prisma.TransactionClient) => Promise<void>;
    } = {},
  ): Promise<{ holdingsCount: number }> {
    // `itemId` comes from the request body. Resolve the item and check it
    // belongs to the caller BEFORE touching the secret store or Plaid, the same
    // order removeItem uses (WR-08). Another cardholder's item, or one that does
    // not exist, is a 404 and nothing else runs; before this, the only stop was
    // the secret store's per-user key, and the miss surfaced as a 500.
    const item = await this.prisma.plaidItem.findUnique({ where: { itemId } });
    if (!item || item.userId !== userId) throw new NotFoundException('item not found');

    const accessToken = await this.secrets.getAccessToken(userId, itemId);
    const response = await this.plaid.investmentsHoldingsGet({ access_token: accessToken });
    const { holdings, securities, accounts } = response.data;

    const securityIdMap = await this.upsertSecurities(securities);

    await this.prisma.$transaction(async (tx) => {
      await tx.portfolioHolding.deleteMany({ where: { plaidItemId: item.id } });
      if (holdings.length) {
        await tx.portfolioHolding.createMany({
          data: holdings.map((h: Holding) => ({
            userId,
            plaidItemId: item.id,
            plaidAccountId: h.account_id,
            securityId: securityIdMap.get(h.security_id)!,
            quantity: h.quantity ?? 0,
            institutionValue: h.institution_value ?? null,
            institutionPrice: h.institution_price ?? null,
            costBasis: h.cost_basis ?? null,
            vestedQuantity: h.vested_quantity ?? null,
            isoCurrencyCode: h.iso_currency_code ?? h.unofficial_currency_code ?? null,
            priceAsOf: h.institution_price_as_of
              ? new Date(h.institution_price_as_of)
              : null,
          })),
        });
      }
      await tx.plaidItem.update({
        where: { id: item.id },
        data: {
          lastRefreshedAt: new Date(),
          lastRefreshError: null,
          accountsSnapshot: this.toAccountSnapshot(
            accounts ?? [],
          ) as unknown as Prisma.InputJsonValue,
        },
      });

      // Phase 5.1 D-04: run the after-persist hook (typically EligibilityService.evaluate)
      // inside the same tx so partial-write states are impossible.
      if (options.afterPersistInTx) {
        await options.afterPersistInTx(tx);
      }
    });

    this.logger.log(
      `refreshed holdings: user=${userId} item=${itemId} accounts=${accounts.length} holdings=${holdings.length}`,
    );
    return { holdingsCount: holdings.length };
  }

  // D-17: portfolio summary feeds the risk engine
  async getSummary(userId: string): Promise<PortfolioSummary> {
    const [items, holdings, accounts] = await Promise.all([
      this.prisma.plaidItem.findMany({ where: { userId } }),
      this.prisma.portfolioHolding.findMany({
        where: { userId },
        select: { institutionValue: true },
      }),
      this.fetchAllAccountsCash(userId),
    ]);

    const securitiesValue = holdings.reduce(
      (sum, h) => sum + (h.institutionValue ? Number(h.institutionValue) : 0),
      0,
    );

    const lastRefreshedAt = items
      .map((i) => i.lastRefreshedAt)
      .filter((d): d is Date => !!d)
      .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

    return {
      userId,
      totalValue: securitiesValue + accounts.cashValue,
      securitiesValue,
      cashValue: accounts.cashValue,
      itemCount: items.length,
      activeItemCount: items.filter((i) => i.status === 'active').length,
      lastRefreshedAt,
    };
  }

  // D-16: GET /portfolio/holdings
  async getHoldings(userId: string) {
    return this.prisma.portfolioHolding.findMany({
      where: { userId },
      include: { security: true, item: true },
      orderBy: { updatedAt: 'desc' },
    });
  }

  // Phase 08 resume: normalize Plaid `accounts[]` into the persisted snapshot
  // shape. Stores ALL account types — investment-only filtering happens at read
  // (getAccounts) so the display policy can change without re-ingesting.
  private toAccountSnapshot(accounts: InvestmentAccount[]): AccountSnapshot[] {
    return accounts.map((a) => ({
      accountId: a.account_id,
      name: a.name ?? null,
      officialName: a.official_name ?? null,
      mask: a.mask ?? null,
      type: a.type ? String(a.type) : 'unknown',
      subtype: a.subtype != null ? String(a.subtype) : null,
      currentBalance: a.balances?.current ?? null,
      availableBalance: a.balances?.available ?? null,
      isoCurrencyCode: a.balances?.iso_currency_code ?? null,
    }));
  }

  // D-16: GET /portfolio/accounts (also surfaces Plaid item status for D-30 re-auth UX).
  //
  // Phase 08 resume: each item row now carries an additive `accounts[]` of its
  // REAL investment accounts (from the persisted snapshot), filtered to
  // type === 'investment' — a brokerage-linking app surfaces the user's
  // brokerage/IRA/401k accounts, not their checking/credit/loan accounts (which
  // Plaid also returns on the item). The item-level fields are unchanged so the
  // existing LinkedAccountsContext consumer keeps working.
  async getAccounts(userId: string) {
    const items = await this.prisma.plaidItem.findMany({
      where: { userId },
      orderBy: { linkedAt: 'desc' },
    });
    return items.map((i) => {
      const snapshot =
        (i.accountsSnapshot as unknown as AccountSnapshot[] | null) ?? [];
      const accounts = snapshot.filter((a) => a.type === 'investment');
      return {
        itemId: i.itemId,
        institutionId: i.institutionId,
        institutionName: i.institutionName,
        status: i.status,
        errorCode: i.errorCode,
        linkedAt: i.linkedAt,
        lastRefreshedAt: i.lastRefreshedAt,
        accounts,
      };
    });
  }

  // D-31: hard delete on removal (MVP)
  async removeItem(userId: string, itemId: string): Promise<void> {
    // WR-08 (08 REVIEW): resolve the item and assert OWNERSHIP **before** running
    // any external side effect. `itemId` is attacker-controlled (path param);
    // running `plaid.itemRemove` + `secrets.invalidate` against an unverified
    // `itemId` first turned this into a cross-tenant invalidation/removal
    // primitive (the side effects fired before the `item.userId === userId`
    // check at the end). Now an item that does not exist or belongs to another
    // user 404s up front and NO external state is touched.
    const item = await this.prisma.plaidItem.findUnique({ where: { itemId } });
    if (!item || item.userId !== userId) throw new NotFoundException('item not found');

    const accessToken = await this.secrets.getAccessToken(userId, itemId).catch(() => null);
    if (accessToken) {
      await this.plaid
        .itemRemove({ access_token: accessToken })
        .catch((err) =>
          this.logger.warn(`Plaid itemRemove failed (continuing local delete): ${err.message}`),
        );
    }
    await this.secrets.invalidate(userId, itemId);
    await this.prisma.plaidItem.delete({ where: { id: item.id } });
  }

  /**
   * Returns the userIds + itemIds of every active item — used by the scheduled
   * refresh job to iterate.
   */
  async listActiveItems() {
    return this.prisma.plaidItem.findMany({
      where: { status: 'active' },
      select: { userId: true, itemId: true },
    });
  }

  private async upsertSecurities(securities: PlaidSecurity[]): Promise<Map<string, string>> {
    const idMap = new Map<string, string>();
    for (const s of securities) {
      const row = await this.prisma.security.upsert({
        where: { plaidSecurityId: s.security_id },
        create: {
          plaidSecurityId: s.security_id,
          tickerSymbol: s.ticker_symbol ?? null,
          cusip: s.cusip ?? null,
          isin: s.isin ?? null,
          name: s.name ?? null,
          type: s.type ?? null,
          closePrice: s.close_price ?? null,
          closePriceAsOf: s.close_price_as_of ? new Date(s.close_price_as_of) : null,
          isoCurrencyCode: s.iso_currency_code ?? s.unofficial_currency_code ?? null,
          // Phase 5.1a: 6 new fields for the eligibility classifier.
          // JSONB null handling uses Prisma.JsonNull (writes JSON null into the column,
          // not SQL NULL) so the classifier sees a stable `null` value either way — matches
          // "Plaid said null" semantics without a third-state ambiguity. Plain `?? null`
          // would not type-check against Prisma 7's InputJsonValue.
          subtype: s.subtype ?? null,
          isCashEquivalent: s.is_cash_equivalent ?? null,
          marketIdentifierCode: s.market_identifier_code ?? null,
          cfiCode: s.cfi_code ?? null,
          optionContract: (s.option_contract as unknown as Prisma.InputJsonValue) ?? Prisma.JsonNull,
          fixedIncome: (s.fixed_income as unknown as Prisma.InputJsonValue) ?? Prisma.JsonNull,
        },
        update: {
          tickerSymbol: s.ticker_symbol ?? null,
          name: s.name ?? null,
          type: s.type ?? null,
          closePrice: s.close_price ?? null,
          closePriceAsOf: s.close_price_as_of ? new Date(s.close_price_as_of) : null,
          // Phase 5.1a: same 6 fields on the update path so the upsert is idempotent.
          subtype: s.subtype ?? null,
          isCashEquivalent: s.is_cash_equivalent ?? null,
          marketIdentifierCode: s.market_identifier_code ?? null,
          cfiCode: s.cfi_code ?? null,
          optionContract: (s.option_contract as unknown as Prisma.InputJsonValue) ?? Prisma.JsonNull,
          fixedIncome: (s.fixed_income as unknown as Prisma.InputJsonValue) ?? Prisma.JsonNull,
        },
      });
      idMap.set(s.security_id, row.id);
    }
    return idMap;
  }

  private async fetchAllAccountsCash(userId: string): Promise<{ cashValue: number }> {
    // D-07: aggregate cash balances from /accounts/balance/get across active items
    const items = await this.prisma.plaidItem.findMany({
      where: { userId, status: 'active' },
    });
    let cashValue = 0;
    for (const item of items) {
      try {
        const accessToken = await this.secrets.getAccessToken(userId, item.itemId);
        const resp = await this.plaid.accountsBalanceGet({ access_token: accessToken });
        for (const acct of resp.data.accounts as AccountBase[]) {
          if (acct.type === 'depository' || acct.subtype === 'cash management') {
            cashValue += Number(acct.balances.current ?? acct.balances.available ?? 0);
          }
        }
      } catch (err: any) {
        this.logger.warn(`balance fetch failed for item=${item.itemId}: ${err.message}`);
      }
    }
    return { cashValue };
  }

  private async captureAcatsAuth(
    userId: string,
    itemId: string,
    accessToken: string,
  ): Promise<void> {
    const item = await this.prisma.plaidItem.findUniqueOrThrow({ where: { itemId } });
    const resp = await this.plaid.investmentsAuthGet({ access_token: accessToken });

    const acatsNumbers = resp.data.numbers.acats ?? [];
    if (acatsNumbers.length === 0) return;

    const encKey = this.config.get<string>('ACATS_AUTH_ENCRYPTION_KEY');
    if (!encKey) throw new Error('ACATS_AUTH_ENCRYPTION_KEY missing');

    const primary = acatsNumbers[0];
    // owners[] is top-level on the response, keyed back to accounts via account_id
    const owner = resp.data.owners.find((o) => o.account_id === primary.account_id);
    const holderName = owner?.names?.[0] ?? null;
    // data_sources is structurally typed, not string-keyed; capture provenance later if needed
    const dataSource = null;

    await this.prisma.plaidAcatsAuth.upsert({
      where: { plaidItemId: item.id },
      create: {
        userId,
        plaidItemId: item.id,
        plaidAccountId: primary.account_id,
        accountNumberCipher: encrypt(primary.account, encKey),
        dtcNumbers: primary.dtc_numbers ?? [],
        holderName,
        dataSource,
      },
      update: {
        accountNumberCipher: encrypt(primary.account, encKey),
        dtcNumbers: primary.dtc_numbers ?? [],
        holderName,
        dataSource,
      },
    });
  }
}
