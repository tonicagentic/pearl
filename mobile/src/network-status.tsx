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
import { onlineManager } from "@tanstack/react-query";

type NetworkStatusValue = {
  readonly offline: boolean;
  /**
   * Prefer a shorter quick-path history window (cellular or offline).
   * Wi‑Fi / ethernet leave this false.
   */
  readonly slowLink: boolean;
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
  const [offline, setOffline] = useState(false);
  const [slowLink, setSlowLink] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const apply = (state: Network.NetworkState) => {
      const connected =
        state.isConnected !== false && state.isInternetReachable !== false;
      setOffline(!connected);
      const cellular =
        state.type === Network.NetworkStateType.CELLULAR;
      setSlowLink(!connected || cellular);
    };
    void Network.getNetworkStateAsync()
      .then((state) => {
        if (cancelled) return;
        apply(state);
      })
      .catch(() => {
        // Keep the last known value when the probe fails.
      });

    const subscription = Network.addNetworkStateListener((state) => {
      apply(state);
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    onlineManager.setOnline(!offline);
  }, [offline]);

  const reportNetworkFailure = useCallback(() => {
    setOffline(true);
    setSlowLink(true);
    onlineManager.setOnline(false);
  }, []);

  const reportNetworkSuccess = useCallback(() => {
    setOffline(false);
    onlineManager.setOnline(true);
  }, []);

  const value = useMemo(
    () => ({
      offline,
      slowLink,
      reportNetworkFailure,
      reportNetworkSuccess,
    }),
    [offline, slowLink, reportNetworkFailure, reportNetworkSuccess],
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
      slowLink: false,
      reportNetworkFailure: () => {},
      reportNetworkSuccess: () => {},
    };
  }
  return context;
}
