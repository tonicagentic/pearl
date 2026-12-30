import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { AppState } from "react-native";

import { createCharacterSync, type PearlCharacterState } from "@/lib/pearl-character/sync";
import { authedFetch } from "@/src/http";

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
  const store = useMemo(() => createCharacterSync(accountId, authedFetch), [accountId]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const { refresh } = state;
  useEffect(() => {
    if (!accountId) return;
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") refresh();
    });
    return () => subscription.remove();
  }, [accountId, refresh]);

  return <PearlCharacterContext value={state}>{children}</PearlCharacterContext>;
}
