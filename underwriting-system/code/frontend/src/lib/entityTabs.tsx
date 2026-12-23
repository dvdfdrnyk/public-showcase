// Generic VSCode-style tab store factory (nav overhaul, extracted from the deal-tabs store so the
// FULL tab UX — open/close/pin/reorder/last-section memory/persistence — is implemented ONCE and
// reused by every tabbed entity (deals, lenders, ...). A caller instantiates it with its own
// localStorage keys + route param via createEntityTabs(config); the deal + lender modules are thin
// wrappers that re-expose this store under their own field names (openDeals/openLenders, etc.).
//
// URL IS THE SOURCE OF TRUTH. Items are addressable at /<base>/:<routeParam>/:section; useActiveItem()
// is route-aware (the :routeParam wins when present, else the store's activeId mirror applies), so the
// detail screens track the route with no flash-of-wrong-item race.
//
// PERSISTENCE: openItems (order + pins), activeId/Name, and the last-section map persist to
// localStorage under the caller's keys. Optional legacy single-selection keys migrate forward once.

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useParams } from "react-router-dom";

/** One open tab. `pinned` tabs sort to the front and resist close-others / close-all. */
export interface OpenItem {
  id: string;
  name: string;
  pinned?: boolean;
}

/** localStorage key set + behavior config for one entity's tab store. */
export interface EntityTabsConfig {
  keys: {
    open: string;
    activeId: string;
    activeName: string;
    lastSection: string;
    /** Optional legacy single-selection keys, migrated forward into one open tab on first load. */
    legacyId?: string;
    legacyName?: string;
  };
  /** Initial active id when none is persisted (e.g. seed parity). Defaults to null. */
  initialActiveId?: () => string | null;
  /** The route param that carries the active item id (e.g. "dealId", "lenderId"). */
  routeParam: string;
}

export interface EntityTabsStore {
  /** Open tabs, already ordered pinned-first (display order == array order). */
  openItems: OpenItem[];
  /** The active item mirror. The URL is authoritative on a detail route; this is the off-route value. */
  activeId: string | null;
  activeName: string | null;
  /** Per-item memory of the last section visited, so a tab click returns where you left off. */
  lastSection: Record<string, string>;

  /** Open an item (add the tab if absent) and make it active. */
  open: (id: string, name?: string | null) => void;
  /** Close a tab. Returns the id that should become active (or null), so the caller can navigate. */
  close: (id: string) => string | null;
  /** Set the active item mirror (called from the URL sync and on open/select). */
  setActive: (id: string, name?: string | null) => void;
  /** Move a tab from one index to another (drag reorder), kept pinned-first; persists. */
  reorder: (fromIndex: number, toIndex: number) => void;
  /** Pin / unpin a tab. Pinned tabs sort first and survive close-others / close-all. */
  togglePin: (id: string) => void;
  /** Close every tab except `id` (and pinned tabs). Returns the next active id. */
  closeOthers: (id: string) => string | null;
  /** Close every non-pinned tab. Returns the next active id. */
  closeAll: () => string | null;
  /** Close every non-pinned tab to the right of `id`. Returns the next active id. */
  closeToRight: (id: string) => string | null;
  /** Record the last section visited for an item. */
  setLastSection: (id: string, section: string) => void;
  /** Drop any open tab whose id is not in `validIds` (called once the live list loads). */
  pruneOpen: (validIds: string[]) => void;
  /** Open + activate an item (back-compat alias used by list / "new" / banner call sites). */
  selectItem: (id: string, name?: string | null) => void;
  /** Clear everything (close all tabs, no active item). */
  clear: () => void;
}

/** The route-aware active-item view (the back-compat shape detail screens consume). */
export interface ActiveItem {
  id: string | null;
  name: string | null;
  selectItem: (id: string, name?: string | null) => void;
  clear: () => void;
}

/* ── localStorage helpers (SSR / privacy-mode safe) ───────────────────────── */
function lsGet(key: string): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}
function lsSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* non-fatal: in-memory state still applies for the session. */
  }
}
function lsDel(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* non-fatal. */
  }
}

/** Stable partition: pinned tabs first, original relative order preserved within each group. */
function sortPinnedFirst(list: OpenItem[]): OpenItem[] {
  const pinned = list.filter((d) => d.pinned);
  const rest = list.filter((d) => !d.pinned);
  return [...pinned, ...rest];
}

/** The id that should be active after `closingId` leaves `list`: right neighbor, else left, else null. */
function neighborAfterClose(
  list: OpenItem[],
  closingId: string,
  currentActive: string | null,
): string | null {
  if (currentActive !== closingId) return currentActive;
  const idx = list.findIndex((d) => d.id === closingId);
  if (idx === -1) return currentActive;
  const right = list[idx + 1];
  const left = list[idx - 1];
  return (right ?? left)?.id ?? null;
}

/**
 * Build a tab store (Provider + hooks) for one entity. Called once per entity at module load.
 * The internal logic is entity-agnostic; only the localStorage keys, the seed-parity default, and
 * the route param differ.
 */
export function createEntityTabs(config: EntityTabsConfig): {
  Provider: (props: { children: ReactNode }) => React.ReactElement;
  useTabs: () => EntityTabsStore;
  useActiveItem: () => ActiveItem;
} {
  const { keys } = config;
  const Context = createContext<EntityTabsStore | null>(null);

  function initialOpenItems(): OpenItem[] {
    const raw = lsGet(keys.open);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as OpenItem[];
        if (Array.isArray(parsed)) {
          return sortPinnedFirst(
            parsed
              .filter((d) => d && typeof d.id === "string")
              .map((d) => ({ id: d.id, name: typeof d.name === "string" ? d.name : d.id, pinned: !!d.pinned })),
          );
        }
      } catch {
        /* fall through to migration / empty */
      }
    }
    // Migrate a single legacy selection into one open tab.
    if (keys.legacyId) {
      const legacyId = lsGet(keys.legacyId);
      if (legacyId) {
        const legacyName = (keys.legacyName ? lsGet(keys.legacyName) : null) ?? legacyId;
        return [{ id: legacyId, name: legacyName }];
      }
    }
    return [];
  }

  function initialActiveId(): string | null {
    const persisted = lsGet(keys.activeId) ?? (keys.legacyId ? lsGet(keys.legacyId) : null);
    if (persisted) return persisted;
    return config.initialActiveId ? config.initialActiveId() : null;
  }

  function initialActiveName(): string | null {
    return lsGet(keys.activeName) ?? (keys.legacyName ? lsGet(keys.legacyName) : null);
  }

  function initialLastSection(): Record<string, string> {
    const raw = lsGet(keys.lastSection);
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw) as Record<string, string>;
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function Provider({ children }: { children: ReactNode }) {
    const [openItems, setOpenItems] = useState<OpenItem[]>(() => initialOpenItems());
    const [activeId, setActiveId] = useState<string | null>(() => initialActiveId());
    const [activeName, setActiveName] = useState<string | null>(() => initialActiveName());
    const [lastSection, setLastSectionState] = useState<Record<string, string>>(() =>
      initialLastSection(),
    );

    const persistOpen = useCallback((list: OpenItem[]) => {
      lsSet(keys.open, JSON.stringify(list));
    }, []);

    const setActive = useCallback((id: string, name?: string | null) => {
      setActiveId(id);
      lsSet(keys.activeId, id);
      if (name != null) {
        setActiveName(name);
        lsSet(keys.activeName, name);
      }
    }, []);

    const open = useCallback(
      (id: string, name?: string | null) => {
        setOpenItems((prev) => {
          const existing = prev.find((d) => d.id === id);
          let next: OpenItem[];
          if (existing) {
            // Focus the existing tab; refresh its name if a better one arrived.
            next = name != null && name !== existing.name
              ? prev.map((d) => (d.id === id ? { ...d, name } : d))
              : prev;
          } else {
            next = sortPinnedFirst([...prev, { id, name: name ?? id }]);
          }
          if (next !== prev) persistOpen(next);
          return next;
        });
        setActive(id, name ?? null);
      },
      [persistOpen, setActive],
    );

    // Close-family actions compute from the current (closure) state so they can RETURN the next-active
    // id synchronously — a setOpenItems updater runs after the return, so its result is not visible here.
    const close = useCallback(
      (id: string): string | null => {
        const nextActive = neighborAfterClose(openItems, id, activeId);
        const next = openItems.filter((d) => d.id !== id);
        setOpenItems(next);
        persistOpen(next);
        if (nextActive !== activeId) {
          if (nextActive) setActive(nextActive);
          else {
            setActiveId(null);
            lsDel(keys.activeId);
          }
        }
        return nextActive;
      },
      [openItems, activeId, persistOpen, setActive],
    );

    const reorder = useCallback(
      (fromIndex: number, toIndex: number) => {
        setOpenItems((prev) => {
          if (
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= prev.length ||
            toIndex >= prev.length ||
            fromIndex === toIndex
          ) {
            return prev;
          }
          const copy = [...prev];
          const [moved] = copy.splice(fromIndex, 1);
          copy.splice(toIndex, 0, moved);
          const next = sortPinnedFirst(copy);
          persistOpen(next);
          return next;
        });
      },
      [persistOpen],
    );

    const togglePin = useCallback(
      (id: string) => {
        setOpenItems((prev) => {
          const next = sortPinnedFirst(
            prev.map((d) => (d.id === id ? { ...d, pinned: !d.pinned } : d)),
          );
          persistOpen(next);
          return next;
        });
      },
      [persistOpen],
    );

    const closeOthers = useCallback(
      (id: string): string | null => {
        const next = openItems.filter((d) => d.id === id || d.pinned);
        setOpenItems(next);
        persistOpen(next);
        setActive(id);
        return id;
      },
      [openItems, persistOpen, setActive],
    );

    const closeAll = useCallback((): string | null => {
      const next = openItems.filter((d) => d.pinned);
      // Keep the active item active if it survives (it is pinned); otherwise fall to the first pinned.
      const nextActive = next.some((d) => d.id === activeId)
        ? activeId
        : next[0]?.id ?? null;
      setOpenItems(next);
      persistOpen(next);
      if (nextActive) setActive(nextActive);
      else {
        setActiveId(null);
        lsDel(keys.activeId);
      }
      return nextActive;
    }, [openItems, activeId, persistOpen, setActive]);

    const closeToRight = useCallback(
      (id: string): string | null => {
        const idx = openItems.findIndex((d) => d.id === id);
        if (idx === -1) return activeId;
        const next = openItems.filter((d, i) => i <= idx || d.pinned);
        // If the active tab was among those closed, fall back to the anchor tab.
        let nextActive: string | null = activeId;
        if (activeId && !next.some((d) => d.id === activeId)) nextActive = id;
        setOpenItems(next);
        persistOpen(next);
        if (nextActive && nextActive !== activeId) setActive(nextActive);
        return nextActive;
      },
      [openItems, activeId, persistOpen, setActive],
    );

    const setLastSection = useCallback((id: string, section: string) => {
      setLastSectionState((prev) => {
        if (prev[id] === section) return prev;
        const next = { ...prev, [id]: section };
        lsSet(keys.lastSection, JSON.stringify(next));
        return next;
      });
    }, []);

    const pruneOpen = useCallback(
      (validIds: string[]) => {
        const valid = new Set(validIds);
        setOpenItems((prev) => {
          const next = prev.filter((d) => valid.has(d.id));
          if (next.length === prev.length) return prev;
          persistOpen(next);
          return next;
        });
      },
      [persistOpen],
    );

    const selectItem = useCallback(
      (id: string, name?: string | null) => open(id, name),
      [open],
    );

    const clear = useCallback(() => {
      setOpenItems([]);
      setActiveId(null);
      setActiveName(null);
      lsDel(keys.open);
      lsDel(keys.activeId);
      lsDel(keys.activeName);
    }, []);

    const value = useMemo<EntityTabsStore>(
      () => ({
        openItems,
        activeId,
        activeName,
        lastSection,
        open,
        close,
        setActive,
        reorder,
        togglePin,
        closeOthers,
        closeAll,
        closeToRight,
        setLastSection,
        pruneOpen,
        selectItem,
        clear,
      }),
      [
        openItems,
        activeId,
        activeName,
        lastSection,
        open,
        close,
        setActive,
        reorder,
        togglePin,
        closeOthers,
        closeAll,
        closeToRight,
        setLastSection,
        pruneOpen,
        selectItem,
        clear,
      ],
    );

    return <Context.Provider value={value}>{children}</Context.Provider>;
  }

  function useTabs(): EntityTabsStore {
    const ctx = useContext(Context);
    if (!ctx) {
      throw new Error("useTabs must be used within the matching entity-tabs Provider");
    }
    return ctx;
  }

  function useActiveItem(): ActiveItem {
    const ctx = useContext(Context);
    if (!ctx) {
      throw new Error("useActiveItem must be used within the matching entity-tabs Provider");
    }
    const params = useParams();
    const routeId = params[config.routeParam] ?? null;
    const id = routeId ?? ctx.activeId;
    const name = useMemo(() => {
      if (!id) return null;
      const open = ctx.openItems.find((d) => d.id === id);
      if (open) return open.name;
      return id === ctx.activeId ? ctx.activeName : null;
    }, [id, ctx.openItems, ctx.activeId, ctx.activeName]);
    return { id, name, selectItem: ctx.selectItem, clear: ctx.clear };
  }

  return { Provider, useTabs, useActiveItem };
}
