// Saved-portfolio API client. Replaces Beta 6's localStorage-backed
// _loadSavedPortfolios / _addToSavedPortfolios (line 2693+) with the Node
// backend's CRUD endpoints under /api/portfolios.
//
// Backend row shape (per portfolioStore.js): { id, createdAt, updatedAt?,
// name, p: [{ticker, price, shares}, ...] } — sector/volRange fields are
// optional and only present on portfolios saved from the (eventual) Generate
// Portfolio modal.
//
// Module-scoped cache + pub/sub. Multiple consumers (the QuickLoadCard
// optgroup, the eventual Manage Saved modal, etc.) share one fetched list
// and re-render together when a mutation lands. Avoids coupling saved-
// portfolio state to the Zustand simulation store.

import { apiGet, apiPost, apiPut, apiDelete } from './client.js';

let cache = null;                     // null = never fetched; [] = fetched empty
const subscribers = new Set();        // fn(list) called after every cache write

function notify() {
  for (const fn of subscribers) fn(cache);
}

/** Subscribe to cache changes. Returns an unsubscribe fn. */
export function subscribeSavedPortfolios(fn) {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}

/** Synchronous read of the current cache. `null` if never fetched. */
export function getSavedPortfoliosCache() {
  return cache;
}

/** Force a fresh GET; updates cache and fans out to subscribers. */
export async function refreshSavedPortfolios() {
  const list = await apiGet('/portfolios');
  cache = Array.isArray(list) ? list : [];
  notify();
  return cache;
}

/**
 * Persist a new saved portfolio. Server assigns id + createdAt.
 * @param {{ name: string, p: Array<{ticker:string,price:number,shares:number}> }} payload
 */
export async function createSavedPortfolio(payload) {
  const row = await apiPost('/portfolios', payload);
  await refreshSavedPortfolios();
  return row;
}

export async function updateSavedPortfolio(id, patch) {
  const row = await apiPut(`/portfolios/${encodeURIComponent(id)}`, patch);
  await refreshSavedPortfolios();
  return row;
}

export async function removeSavedPortfolio(id) {
  await apiDelete(`/portfolios/${encodeURIComponent(id)}`);
  await refreshSavedPortfolios();
}
