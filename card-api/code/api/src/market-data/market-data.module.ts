import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MarketDataController } from './market-data.controller';
import { MarketDataService, type TickerPayload } from './market-data.service';
import { YahooFinanceService } from './yahoo-finance.service';
import { FixtureMarketDataService } from './fixture-market-data.service';
import { MassiveMarketDataService } from './massive-market-data.service';
import { InMemoryMarketDataCache, type MarketDataCache } from './market-data.cache';
import { MARKET_DATA_CACHE, MASSIVE_MARKET_DATA } from './market-data.cache.tokens';

// TICKER_CACHE_TTL_MS env var matches the refactor-v1 default (5 min).
const DEFAULT_TICKER_CACHE_TTL_MS = 5 * 60 * 1000;

@Module({
  controllers: [MarketDataController],
  providers: [
    MarketDataService,
    {
      // Portfolio copy: MARKET_DATA_MODE=fixture swaps the Yahoo feed for a
      // local fixture feed with the same contract, so nothing goes to the
      // network. Any other value keeps the original Yahoo feed.
      provide: YahooFinanceService,
      useClass:
        process.env.MARKET_DATA_MODE === 'fixture'
          ? FixtureMarketDataService
          : YahooFinanceService,
    },
    {
      provide: MARKET_DATA_CACHE,
      useFactory: (): MarketDataCache<TickerPayload> => {
        const ttl =
          Number(process.env.TICKER_CACHE_TTL_MS) || DEFAULT_TICKER_CACHE_TTL_MS;
        return new InMemoryMarketDataCache<TickerPayload>(ttl);
      },
    },
    {
      // Supplemental Massive adapter (08-07 role = supplement-fallback). The key
      // is read from ConfigService server-side only; the adapter is never primary.
      provide: MASSIVE_MARKET_DATA,
      useFactory: (config: ConfigService): MassiveMarketDataService =>
        new MassiveMarketDataService({
          apiKey: config.get<string>('MASSIVE_API_KEY'),
        }),
      inject: [ConfigService],
    },
  ],
  exports: [MarketDataService],
})
export class MarketDataModule {}
