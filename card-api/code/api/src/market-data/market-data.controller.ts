// 23-street-internal market-data endpoints. NOT exposed to LendAPI or the cardholder app —
// these exist purely so the future RiskEngineService (post-Tier-2 lift) can fetch ticker
// + risk-free-rate inputs without re-fetching Yahoo on every assess() call.
//
// Routes:
//   GET /market/tickers/:symbol?range=1y|2y|5y  → port of refactor-v1 /api/tickers/:symbol
//   GET /market/rfr                              → port of refactor-v1 /api/rfr

import { Controller, Get, Param, Query } from '@nestjs/common';
import { MarketDataService, type TickerRange } from './market-data.service';

// 23-street-internal market-data fetch surface (public market data, no user scope).
//
// Authenticated like every other route: any valid bearer token, either role.
// It used to be @Public(), which made it an open, unauthenticated proxy to the
// upstream feed whose every new symbol also grew the in-memory cache. Nothing
// calls it without a token (the monitor uses the devops /api/tickers alias).
@Controller('market')
export class MarketDataController {
  constructor(private readonly marketData: MarketDataService) {}

  @Get('tickers/:symbol')
  async ticker(
    @Param('symbol') symbol: string,
    @Query('range') range: string = '2y',
  ) {
    return this.marketData.getTicker(symbol, range as TickerRange);
  }

  @Get('rfr')
  async rfr() {
    return this.marketData.getRfr();
  }
}
