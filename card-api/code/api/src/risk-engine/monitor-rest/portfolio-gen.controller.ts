// Portfolio-generation REST surface — NestJS port of the Express
// `4. Code/risk-engine/backend/src/routes/portfolio.js` GENERATION half
// (singular `/api/portfolio`, slice A.2.5).
//
// RESTORES 08-11 monitor parity: the monitor's Generate Portfolio modal POSTs
// generate-tickers + generate-weights; 08-05's sim-only port left them 404ing
// (the modal hung on its loading spinner). Shapes reproduced VERBATIM.
//
// NOTE — path does NOT collide with the cardholder `@Controller('portfolio')`
// (Plaid link/exchange/summary): that surface is mounted at `/portfolio`, this
// one at `/api/portfolio`.
//
// SCOPE: only the two CONSUMED generation POSTs are ported. The Generate modal
// builds `filteredPool` from its own frontend-static GENERATION_POOL and sends
// it, so the backend never needs the static pool/company-name/preset data — the
// unconsumed reference GETs (/library, /sectors, /company-names, /sector) are
// intentionally NOT ported (no caller). If `filteredPool` is omitted (the
// GENERATION_POOL fallback path, unreachable from the UI) the route 400s.
//
// AUTH: devops-gated (same monitor threat model as SimController).

import { Controller, Post, Body, HttpCode, HttpException, HttpStatus } from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { generateTickers, generateWeights, SectorPool } from '../compute/generation';

const bad = (message: string, code = 'INVALID_INPUT'): never => {
  throw new HttpException({ code, message }, HttpStatus.BAD_REQUEST);
};

@Roles('devops')
@Controller('api/portfolio')
export class PortfolioGenController {
  /**
   * POST /api/portfolio/generate-tickers
   *   body: { T: number, filteredPool: SectorPool[], existingTickers?: string[] }
   */
  @HttpCode(200)
  @Post('generate-tickers')
  generateTickersRoute(@Body() body: any) {
    const { T, filteredPool, existingTickers } = body || {};
    if (!Number.isInteger(T) || T < 1) bad('T must be a positive integer');
    if (!Array.isArray(filteredPool)) {
      bad(
        'filteredPool (SectorPool[]) is required — the server-side GENERATION_POOL fallback is not ported',
        'POOL_REQUIRED',
      );
    }
    if ((filteredPool as SectorPool[]).length === 0) bad('filtered pool is empty', 'EMPTY_POOL');
    const existingSet = new Set<string>(
      Array.isArray(existingTickers) ? existingTickers.map((t: unknown) => String(t).toUpperCase()) : [],
    );
    return generateTickers(T, filteredPool as SectorPool[], existingSet);
  }

  /**
   * POST /api/portfolio/generate-weights
   *   body: { positions: Array<{fetchedPrice:number}>, GMV: number }
   */
  @HttpCode(200)
  @Post('generate-weights')
  generateWeightsRoute(@Body() body: any) {
    const { positions, GMV } = body || {};
    if (!Array.isArray(positions) || positions.length === 0) {
      bad('positions must be a non-empty array');
    }
    for (const pos of positions) {
      if (
        !pos ||
        typeof pos.fetchedPrice !== 'number' ||
        !Number.isFinite(pos.fetchedPrice) ||
        pos.fetchedPrice <= 0
      ) {
        bad('every position must have a positive numeric fetchedPrice');
      }
    }
    if (typeof GMV !== 'number' || !Number.isFinite(GMV) || GMV <= 0) {
      bad('GMV must be a positive finite number');
    }
    return generateWeights(positions, GMV);
  }
}
