// Tickers + RFR alias surface for the dev/ops monitor's verbatim `/api/*`
// contract. The functionality already exists at the 23-street-internal
// `/market/tickers/:symbol` + `/market/rfr` (MarketDataController, @Public), but
// the repointed monitor's `lib/api/tickers.js` / `rfr.js` clients target the
// Express paths `/api/tickers/:symbol?range=` + `/api/rfr`. 08-05 omitted these
// (documented Rule-3 deviation: the engine runs on defaults). 08-11 restores
// them by aliasing onto the existing MarketDataService so the monitor's Generate
// Portfolio price-fetch + historical-log-returns lookups work end-to-end.
//
// AUTH: devops-gated, like the rest of the monitor `/api/*` surface (the monitor
// client sends the devops bearer on every `/api/*` request). The Yahoo/Massive
// market data is public, but the gate keeps the surface uniform with sim /
// analytics / portfolios.

import { Controller, Get, Param, Query } from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { MarketDataService, type TickerRange } from '../../market-data/market-data.service';

@Roles('devops')
@Controller('api')
export class TickersController {
  constructor(private readonly marketData: MarketDataService) {}

  /** GET /api/tickers/:symbol?range=1y|2y|5y — TickerPayload (drift/vol/lastClose/logReturns/…). */
  @Get('tickers/:symbol')
  ticker(@Param('symbol') symbol: string, @Query('range') range = '2y') {
    return this.marketData.getTicker(symbol, range as TickerRange);
  }

  /** GET /api/rfr — current risk-free rate. */
  @Get('rfr')
  rfr() {
    return this.marketData.getRfr();
  }
}
