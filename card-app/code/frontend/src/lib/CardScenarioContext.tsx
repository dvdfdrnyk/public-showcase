// The card utilization preset picked in Settings → Developer. The figures
// themselves come from the pure generator in `cardScenario.ts`, which
// `usePortfolioData` runs against the current credit line. Persisted to
// localStorage, like the data-source toggle, so a reload keeps the choice.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_CARD_PRESET,
  isCardPresetId,
  type CardPresetId,
} from "@/lib/cardScenario";

const STORAGE_KEY = "standard-card.cardPreset";

interface CardScenarioContextValue {
  presetId: CardPresetId;
  setPresetId: (id: CardPresetId) => void;
}

const CardScenarioContext = createContext<CardScenarioContextValue | null>(null);

function readInitial(): CardPresetId {
  if (typeof window === "undefined") return DEFAULT_CARD_PRESET;
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return isCardPresetId(stored) ? stored : DEFAULT_CARD_PRESET;
}

export function CardScenarioProvider({ children }: { children: ReactNode }) {
  const [presetId, setPresetIdState] = useState<CardPresetId>(readInitial);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STORAGE_KEY, presetId);
  }, [presetId]);

  const setPresetId = useCallback((id: CardPresetId) => {
    setPresetIdState(id);
  }, []);

  const value = useMemo(() => ({ presetId, setPresetId }), [presetId, setPresetId]);

  return (
    <CardScenarioContext.Provider value={value}>
      {children}
    </CardScenarioContext.Provider>
  );
}

export function useCardScenario() {
  const ctx = useContext(CardScenarioContext);
  if (!ctx) {
    throw new Error("useCardScenario must be used within a CardScenarioProvider");
  }
  return ctx;
}
