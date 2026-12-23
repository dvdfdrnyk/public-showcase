// Active data-source toggle — picks which CSV drives portfolio totals,
// credit limit, chart series, and per-account balances at render time.
//   • v1 — `portfolio-history.csv` (existing demo, ~$128k portfolio).
//   • v2 — `portfolio-history-v2.csv` (sim engine output, ~$533k, carries
//          per-row collateral / credit / VaR).
// Persists the choice to localStorage so a reload preserves the selection
// (Settings is the surface, but the toggle is global state).
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type DataSourceVersion = "v1" | "v2";

const STORAGE_KEY = "standard-card.dataSource";
const DEFAULT_VERSION: DataSourceVersion = "v1";

interface DataSourceContextValue {
  version: DataSourceVersion;
  setVersion: (v: DataSourceVersion) => void;
}

const DataSourceContext = createContext<DataSourceContextValue | null>(null);

function readInitial(): DataSourceVersion {
  if (typeof window === "undefined") return DEFAULT_VERSION;
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored === "v1" || stored === "v2" ? stored : DEFAULT_VERSION;
}

export function DataSourceProvider({ children }: { children: ReactNode }) {
  const [version, setVersionState] = useState<DataSourceVersion>(readInitial);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STORAGE_KEY, version);
  }, [version]);

  const setVersion = useCallback((v: DataSourceVersion) => {
    setVersionState(v);
  }, []);

  const value = useMemo(() => ({ version, setVersion }), [version, setVersion]);

  return (
    <DataSourceContext.Provider value={value}>
      {children}
    </DataSourceContext.Provider>
  );
}

export function useDataSource() {
  const ctx = useContext(DataSourceContext);
  if (!ctx) {
    throw new Error("useDataSource must be used within a DataSourceProvider");
  }
  return ctx;
}
