// Saved-portfolio CRUD REST surface — NestJS port of the Express
// `4. Code/risk-engine/backend/src/routes/portfolios.js` (plural `/api/
// portfolios`, NOT the cardholder `@Controller('portfolio')` Plaid surface).
//
// RESTORES 08-11 monitor parity: the repointed monitor's `lib/api/portfolios.js`
// client (Save / Manage / Edit Saved Portfolios) targets these paths; 08-05's
// sim-only port left them 404ing. Shapes reproduced VERBATIM: list → 200 [],
// create → 201 row, update → 200 row / 404, delete → 204 / 404.
//
// AUTH: devops-gated (same monitor threat model as SimController).

import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  HttpCode,
  NotFoundException,
} from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { SavedPortfolioStore } from './saved-portfolio.store';

@Roles('devops')
@Controller('api/portfolios')
export class PortfoliosController {
  constructor(private readonly store: SavedPortfolioStore) {}

  /** GET /api/portfolios — list all saved portfolios. */
  @Get()
  list() {
    return this.store.list();
  }

  /** POST /api/portfolios — create a saved portfolio (201). */
  @Post()
  @HttpCode(201)
  create(@Body() body: Record<string, unknown>) {
    return this.store.create(body || {});
  }

  /** PUT /api/portfolios/:id — patch a saved portfolio (404 when absent). */
  @Put(':id')
  async update(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    const updated = await this.store.update(id, body || {});
    if (!updated) throw new NotFoundException({ code: 'NOT_FOUND', message: 'portfolio not found' });
    return updated;
  }

  /** DELETE /api/portfolios/:id — remove a saved portfolio (204 / 404). */
  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string) {
    const ok = await this.store.remove(id);
    if (!ok) throw new NotFoundException({ code: 'NOT_FOUND', message: 'portfolio not found' });
  }
}
