// DI tokens kept separate from the cache implementation so MarketDataService can
// import them without circular references when the impl class moves to its own file.

export const MARKET_DATA_CACHE = 'MARKET_DATA_CACHE';

// DI token for the supplemental Massive adapter (08-07 role = supplement-fallback).
// Kept here (alongside MARKET_DATA_CACHE) so market-data.service.ts can @Inject it
// without importing the concrete class at construction time.
export const MASSIVE_MARKET_DATA = 'MASSIVE_MARKET_DATA';

export type { MarketDataCache } from './market-data.cache';
