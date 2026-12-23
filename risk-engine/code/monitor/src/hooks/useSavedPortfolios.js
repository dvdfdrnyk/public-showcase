// React hook over the saved-portfolios cache in lib/api/portfolios.js.
// Fetches once on first mount across the app; subsequent consumers reuse
// the cached list. Mutations elsewhere (createSavedPortfolio etc.) refresh
// the cache + notify all subscribers, so every consumer re-renders.
//
// Returns { list, loading, error }. Mutations are intentionally not exposed
// here — call the API client functions directly from the action handler.

import { useEffect, useState } from 'react';
import {
  subscribeSavedPortfolios, refreshSavedPortfolios, getSavedPortfoliosCache,
} from '../lib/api/portfolios.js';

export function useSavedPortfolios() {
  const initial = getSavedPortfoliosCache();
  const [list, setList]       = useState(initial ?? []);
  const [loading, setLoading] = useState(initial === null);
  const [error, setError]     = useState(null);

  useEffect(() => {
    const unsub = subscribeSavedPortfolios((next) => {
      setList(next ?? []);
    });

    if (getSavedPortfoliosCache() === null) {
      refreshSavedPortfolios()
        .catch((err) => setError(err))
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }

    return unsub;
  }, []);

  return { list, loading, error };
}
