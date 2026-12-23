// File-backed saved-portfolio store — NestJS port of the Express
// `4. Code/risk-engine/backend/src/services/portfolioStore.js` (trivial JSON
// CRUD). Lifted for 08-11 monitor parity so the repointed monitor's Save /
// Manage / Edit Saved Portfolios feature works against NestJS instead of 404ing.
//
// Faithful 1:1 port: a JSON file under the api package's data/ dir (override
// with SAVED_PORTFOLIOS_FILE). Kept file-backed rather than Prisma to mirror
// Express exactly and avoid a migration for a low-stakes dev/ops convenience
// feature (the demo critical path does not touch it). Swap for a DB driver
// later without changing the controller.

import { Injectable } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';

export interface SavedPortfolioRow {
  id: string;
  createdAt: number;
  updatedAt?: number;
  [key: string]: unknown;
}

/** Fields only the server writes; dropped from any request body. */
const SERVER_FIELDS = new Set(['id', 'createdAt', 'updatedAt', '__proto__', 'constructor', 'prototype']);

function clientFields(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body ?? {})) {
    if (!SERVER_FIELDS.has(key)) out[key] = value;
  }
  return out;
}

@Injectable()
export class SavedPortfolioStore {
  private readonly file =
    process.env.SAVED_PORTFOLIOS_FILE ||
    path.resolve(process.cwd(), 'data', 'saved-portfolios.json');

  private async read(): Promise<SavedPortfolioRow[]> {
    try {
      const raw = await fs.readFile(this.file, 'utf8');
      return JSON.parse(raw);
    } catch (err: any) {
      if (err?.code === 'ENOENT') return [];
      throw err;
    }
  }

  private async write(rows: SavedPortfolioRow[]): Promise<void> {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    await fs.writeFile(this.file, JSON.stringify(rows, null, 2));
  }

  async list(): Promise<SavedPortfolioRow[]> {
    return this.read();
  }

  async create(p: Record<string, unknown>): Promise<SavedPortfolioRow> {
    const rows = await this.read();
    // The server owns id and the timestamps: they are set AFTER the body is
    // spread, so a body cannot choose its own id (or reuse an existing one).
    const row: SavedPortfolioRow = { ...clientFields(p), id: randomUUID(), createdAt: Date.now() };
    rows.push(row);
    await this.write(rows);
    return row;
  }

  async update(id: string, patch: Record<string, unknown>): Promise<SavedPortfolioRow | null> {
    const rows = await this.read();
    const i = rows.findIndex((r) => r.id === id);
    if (i === -1) return null;
    rows[i] = {
      ...rows[i],
      ...clientFields(patch),
      id,
      createdAt: rows[i].createdAt,
      updatedAt: Date.now(),
    };
    await this.write(rows);
    return rows[i];
  }

  async remove(id: string): Promise<boolean> {
    const rows = await this.read();
    const next = rows.filter((r) => r.id !== id);
    if (next.length === rows.length) return false;
    await this.write(next);
    return true;
  }
}
