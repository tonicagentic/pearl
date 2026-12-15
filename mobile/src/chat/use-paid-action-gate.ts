import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { useAuth } from "../auth";
import { useNetworkStatus } from "../network-status";
import { paidActionBlock, type PaidActionGate } from "./paid-action";

/** A change in access only changes availability. Never retain a send callback. */
export function usePaidActionGate(): PaidActionGate {
  const { billingReady, needsSignup, refreshGuestGate } = useAuth();
  const { offline } = useNetworkStatus();
  const block = paidActionBlock({ offline, billingReady, needsSignup });
  const current = useRef(block);
  useLayoutEffect(() => {
    current.current = block;
    return () => {
      current.current = "offline";
    };
  }, [block]);
  const getBlock = useCallback(() => current.current, []);
  return useMemo(
    () => ({ block, getBlock, refresh: refreshGuestGate }),
    [block, getBlock, refreshGuestGate],
  );
}
