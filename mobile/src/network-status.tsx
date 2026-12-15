import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import * as Network from "expo-network";
import { AppState } from "react-native";
import { onlineManager } from "@tanstack/react-query";

type NetworkStatusValue = {
  readonly offline: boolean;
  /** Mark offline after a transport failure (no HTTP response). */
  readonly reportNetworkFailure: () => void;
  /** Clear offline after a successful response. */
  readonly reportNetworkSuccess: () => void;
};

const NetworkStatusContext = createContext<NetworkStatusValue | null>(null);

/**
 * One offline signal for the signed-in tree.
 * expo-network drives the radio state; failed fetches can also set it.
 */
export function NetworkStatusProvider({
  children,
}: {
  readonly children: ReactNode;
}) {
  const [offline, setOffline] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const apply = (state: Network.NetworkState) => {
      const connected =
        state.isConnected !== false && state.isInternetReachable !== false;
      setOffline(!connected);
    };
    const probe = () => void Network.getNetworkStateAsync()
      .then(state => { if (!cancelled) apply(state); })
      .catch(() => { /* keep the last radio state */ });
    probe();
    const foreground = AppState.addEventListener("change", state => {
      if (state === "active") probe();
    });

    const subscription = Network.addNetworkStateListener((state) => {
      apply(state);
    });
    return () => {
      cancelled = true;
      foreground.remove();
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    onlineManager.setOnline(!offline);
    // A DNS failure can recover without a radio transition.
    if (!offline) return;
    const timer = setInterval(() => {
      if (AppState.currentState !== "active") return;
      void Network.getNetworkStateAsync().then(state => {
        if (state.isConnected && state.isInternetReachable !== false) {
          setOffline(false);
        }
      }).catch(() => {});
    }, 30_000);
    return () => clearInterval(timer);
  }, [offline]);

  const reportNetworkFailure = useCallback(() => {
    setOffline(true);
    onlineManager.setOnline(false);
  }, []);

  const reportNetworkSuccess = useCallback(() => {
    setOffline(false);
    onlineManager.setOnline(true);
  }, []);

  const value = useMemo(
    () => ({
      offline,
      reportNetworkFailure,
      reportNetworkSuccess,
    }),
    [offline, reportNetworkFailure, reportNetworkSuccess],
  );

  return (
    <NetworkStatusContext.Provider value={value}>
      {children}
    </NetworkStatusContext.Provider>
  );
}

export function useNetworkStatus(): NetworkStatusValue {
  const context = useContext(NetworkStatusContext);
  if (!context) {
    return {
      offline: false,
      reportNetworkFailure: () => {},
      reportNetworkSuccess: () => {},
    };
  }
  return context;
}
