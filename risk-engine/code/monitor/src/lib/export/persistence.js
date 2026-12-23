// Portfolio JSON export + import.
// Beta 6 source: lines 2773-2793 (export) + 4033-4051 (import handler).
//
// JSON shape matches Beta 6's _buildExportObject (line 2773) so files
// produced here are interoperable with the original Beta 6 import.

import { useStore } from '../../store/index.js';
import { downloadCsv, sanitiseFilename } from './csv.js';
import { loadPreset } from '../portfolio/presets.js';

/**
 * Build the export object — pure. Beta 6 line 2773.
 *
 * @returns {{ name:string, p:Array<{ticker:string, price:number, shares:number}>, exportedAt:string }}
 */
export function buildPortfolioJson() {
  const { positions, params } = useStore.getState();
  return {
    name: params.portfolioName || 'My Portfolio',
    p: positions.map(pos => ({
      ticker: pos.ticker,
      price:  pos.entryPrice,
      shares: pos.shares,
    })),
    exportedAt: new Date().toISOString(),
  };
}

/** Trigger a JSON download of the current portfolio. Beta 6 line 2784. */
export function exportPortfolioJson() {
  const obj  = buildPortfolioJson();
  const json = JSON.stringify(obj, null, 2);
  const filename = `${sanitiseFilename(obj.name)}.json`;
  // Reuse downloadCsv (it just downloads a Blob with the given filename;
  // the file content type is incidentally application/json but the .json
  // extension on the filename is what tools key off).
  downloadCsv(filename, json);
}

/**
 * Validate + load a portfolio JSON object. Beta 6 line 4040 shape check.
 *
 * @returns {{ ok:true, loaded:number, skipped:string[] } | { ok:false, error:string }}
 */
export function loadPortfolioJson(parsed) {
  if (
    !parsed
    || typeof parsed !== 'object'
    || typeof parsed.name !== 'string'
    || !Array.isArray(parsed.p)
    || !parsed.p.every(x => x.ticker && Number.isFinite(x.price) && Number.isFinite(x.shares))
  ) {
    return { ok: false, error: 'INVALID_FORMAT' };
  }
  // Reuse the existing preset loader — same shape, same semantics.
  const result = loadPreset({ name: parsed.name, p: parsed.p }, 'overwrite');
  return result;
}

/**
 * Read a File handle (from an <input type="file">), parse JSON, and load.
 * @returns {Promise<{ok:true, loaded:number, skipped:string[]} | {ok:false, error:string}>}
 */
export async function importPortfolioJsonFile(file) {
  if (!file) return { ok: false, error: 'NO_FILE' };
  let text;
  try { text = await file.text(); }
  catch { return { ok: false, error: 'READ_FAILED' }; }

  let parsed;
  try { parsed = JSON.parse(text); }
  catch { return { ok: false, error: 'BAD_JSON' }; }

  return loadPortfolioJson(parsed);
}
