import { useEffect } from "react";
import { Platform } from "react-native";
import { useQueryClient } from "@tanstack/react-query";

import { useAuth } from "@/src/auth";
import { startBackgroundIapTransactionListener } from "@/src/iap";
import { queryKeys } from "@/src/query-client";

/**
 * Mounts StoreKit's startup `purchaseUpdatedListener` while signed in on iOS
 * so interrupted purchases and Ask-to-Buy approvals are verified and finished.
 */
export function IapTransactionBridge() {
  const { signedIn, isAnonymous } = useAuth();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (Platform.OS !== "ios" || !signedIn || isAnonymous) return;
    return startBackgroundIapTransactionListener(() => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.billingStatus });
    });
  }, [isAnonymous, queryClient, signedIn]);

  return null;
}
