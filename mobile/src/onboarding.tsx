import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  pendingOnboardingState,
  type OnboardingPatch,
  type OnboardingState,
} from "@/lib/onboarding/catalog";
import { fetchOnboarding, saveOnboarding } from "@/src/onboarding-client";

type OnboardingContextValue = {
  readonly state: OnboardingState;
  readonly loading: boolean;
  readonly saving: boolean;
  readonly error: string | null;
  readonly refresh: () => Promise<void>;
  readonly save: (patch: OnboardingPatch) => Promise<boolean>;
};

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function OnboardingProvider({
  enabled,
  accountId,
  children,
}: {
  readonly enabled: boolean;
  readonly accountId: string | null;
  readonly children: ReactNode;
}) {
  const [state, setState] = useState<OnboardingState>(
    pendingOnboardingState,
  );
  const [loading, setLoading] = useState(enabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    if (!enabled || !accountId) {
      setState(pendingOnboardingState());
      setLoading(false);
      setError(null);
      return;
    }
    const request = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const next = await fetchOnboarding();
      if (request === generation.current) setState(next);
    } catch (cause) {
      if (request === generation.current) {
        setError(
          cause instanceof Error ? cause.message : "Could not load setup",
        );
      }
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [accountId, enabled]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      void refresh();
    });
    return () => cancelAnimationFrame(frame);
  }, [refresh]);

  const save = useCallback(
    async (patch: OnboardingPatch) => {
      setSaving(true);
      setError(null);
      try {
        const next = await saveOnboarding(patch);
        setState(next);
        return true;
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Could not save setup",
        );
        return false;
      } finally {
        setSaving(false);
      }
    },
    [],
  );

  const value = useMemo(
    () => ({
      state,
      loading,
      saving,
      error,
      refresh,
      save,
    }),
    [error, loading, refresh, save, saving, state],
  );

  return (
    <OnboardingContext.Provider value={value}>
      {children}
    </OnboardingContext.Provider>
  );
}

export function useOnboarding(): OnboardingContextValue {
  const context = useContext(OnboardingContext);
  if (!context) {
    throw new Error("useOnboarding must be used within OnboardingProvider.");
  }
  return context;
}
