// Ports refactor-v1's in-memory ticker cache (4. Code/risk-engine/backend/src/services/cache.js).
// Beta-6 ref: SBLOC_Portfolio_Risk_Engine_Beta_6.html line 3128 (`_tickerCache`).
//
// Async interface from day one so swapping to Redis or a Prisma-backed
// market_ticker_cache table later (per RISK-ENGINE-INPUTS.md §2f) is a
// one-provider-change in MarketDataModule with zero caller edits.

export interface MarketDataCache<T = unknown> {
  get(key: string): Promise<T | null>;
  set(key: string, value: T, ttlMs?: number): Promise<void>;
  clear(): Promise<void>;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class InMemoryMarketDataCache<T = unknown> implements MarketDataCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();

  constructor(private readonly defaultTtlMs: number) {}

  async get(key: string): Promise<T | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: T, ttlMs?: number): Promise<void> {
    const ttl = ttlMs ?? this.defaultTtlMs;
    this.store.set(key, { value, expiresAt: Date.now() + ttl });
  }

  async clear(): Promise<void> {
    this.store.clear();
  }
}
