/**
 * The monitor's saved-portfolio store owns each row's id and timestamps: a
 * request body cannot pick its own id (or collide with an existing one),
 * rewrite createdAt, or reach an object prototype.
 */
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { SavedPortfolioStore } from './saved-portfolio.store';

describe('SavedPortfolioStore', () => {
  let dir: string;
  let store: SavedPortfolioStore;
  const saved = process.env.SAVED_PORTFOLIOS_FILE;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'saved-portfolios-'));
    process.env.SAVED_PORTFOLIOS_FILE = join(dir, 'rows.json');
    store = new SavedPortfolioStore();
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    if (saved === undefined) delete process.env.SAVED_PORTFOLIOS_FILE;
    else process.env.SAVED_PORTFOLIOS_FILE = saved;
  });

  it('ignores a client-chosen id and createdAt on create', async () => {
    const first = await store.create({ name: 'A' });
    const second = await store.create({ name: 'B', id: first.id, createdAt: 1 });
    expect(second.id).not.toBe(first.id);
    expect(second.createdAt).not.toBe(1);
    expect(second.name).toBe('B');
  });

  it('keeps id and createdAt on update', async () => {
    const row = await store.create({ name: 'A' });
    const updated = await store.update(row.id, { name: 'A2', id: 'other', createdAt: 1 });
    expect(updated).toMatchObject({ id: row.id, createdAt: row.createdAt, name: 'A2' });
    expect(typeof updated!.updatedAt).toBe('number');
  });

  it('does not let a JSON body set a prototype', async () => {
    const body = JSON.parse('{"name":"P","__proto__":{"polluted":true}}');
    const row = await store.create(body);
    expect((row as any).polluted).toBeUndefined();
    expect(({} as any).polluted).toBeUndefined();
  });
});
