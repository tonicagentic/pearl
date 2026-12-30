"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createCharacterSync, type PearlCharacterState } from "@/lib/pearl-character/sync";

const PearlCharacterContext = createContext<PearlCharacterState | null>(null);

export function usePearlCharacter(): PearlCharacterState {
  const state = useContext(PearlCharacterContext);
  if (!state) throw new Error("usePearlCharacter requires PearlCharacterProvider.");
  return state;
}

export function PearlCharacterProvider({
  accountId,
  children,
}: {
  readonly accountId: string | null;
  readonly children: ReactNode;
}) {
  // Swap snapshots immediately without remounting the shell on auth bootstrap.
  const store = useMemo(() => createCharacterSync(accountId, fetch), [accountId]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const { refresh } = state;
  useEffect(() => {
    if (!accountId) return;
    const foreground = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", foreground);
    window.addEventListener("focus", foreground);
    return () => {
      document.removeEventListener("visibilitychange", foreground);
      window.removeEventListener("focus", foreground);
    };
  }, [accountId, refresh]);

  return <PearlCharacterContext value={state}>{children}</PearlCharacterContext>;
}
