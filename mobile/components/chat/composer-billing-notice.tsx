import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { Platform } from "react-native";

import { ComposerAccessNotice } from "@/components/chat/composer-access-notice";
import { UsageLimitCard } from "@/components/chat/usage-limit-card";
import {
  usageLimitPrompt,
  type UsageLimitPlatform,
} from "@/lib/billing/usage-limit-prompt";
import {
  fetchBillingStatus,
  startBillingCheckout,
  startExtendedUsageBilling,
  startUsagePackCheckout,
  updateUsageCap,
} from "@/src/billing-client";
import type { PaidActionGate } from "@/src/chat/paid-action";
import {
  purchaseAppleSubscription,
  purchaseAppleUsagePack,
} from "@/src/iap";
import { openWebUrlExternally } from "@/src/open-web-url";
import { queryKeys } from "@/src/query-client";

function platform(): UsageLimitPlatform {
  if (Platform.OS === "ios") return "ios";
  if (Platform.OS === "android") return "android";
  return "web";
}

export function ComposerBillingNotice({
  gate,
  onSignup,
}: {
  readonly gate: PaidActionGate;
  readonly onSignup: () => void;
}) {
  const blocked = gate.block === "billing";
  const queryClient = useQueryClient();
  const billingQuery = useQuery({
    queryKey: queryKeys.billingStatus,
    queryFn: fetchBillingStatus,
    enabled: blocked,
    staleTime: 0,
  });
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const prompt = blocked
    ? usageLimitPrompt(billingQuery.data ?? null, platform())
    : null;

  const refresh = useCallback(async () => {
    const next = await fetchBillingStatus();
    queryClient.setQueryData(queryKeys.billingStatus, next);
    await gate.refresh();
  }, [gate, queryClient]);

  const upgrade = useCallback(async () => {
    if (pending) return;
    setPending("upgrade");
    setError(null);
    try {
      if (Platform.OS === "ios") {
        await purchaseAppleSubscription();
        await refresh();
      } else {
        openWebUrlExternally(await startBillingCheckout());
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start checkout.");
    } finally {
      setPending(null);
    }
  }, [pending, refresh]);

  const raise = useCallback(async (nextCapCents: number) => {
    if (pending) return;
    setPending(`cap:${nextCapCents}`);
    setError(null);
    try {
      await updateUsageCap(nextCapCents);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update spend cap.");
    } finally {
      setPending(null);
    }
  }, [pending, refresh]);

  const buyPack = useCallback(async (lookupKey: string) => {
    if (pending) return;
    setPending(`pack:${lookupKey}`);
    setError(null);
    try {
      if (Platform.OS === "ios") {
        await purchaseAppleUsagePack(lookupKey);
        await refresh();
      } else {
        openWebUrlExternally(await startUsagePackCheckout(lookupKey));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not buy usage credits.");
    } finally {
      setPending(null);
    }
  }, [pending, refresh]);

  const enableExtended = useCallback(async () => {
    if (pending) return;
    setPending("extended");
    setError(null);
    try {
      openWebUrlExternally(await startExtendedUsageBilling());
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not start extended usage billing.",
      );
    } finally {
      setPending(null);
    }
  }, [pending]);

  if (!gate.block) return null;
  if (prompt) {
    return (
      <UsageLimitCard
        prompt={prompt}
        pending={pending}
        error={error}
        onUpgrade={() => void upgrade()}
        onRaiseCap={(nextCapCents) => void raise(nextCapCents)}
        onBuyPack={(productId) => void buyPack(productId)}
        onEnableExtended={() => void enableExtended()}
      />
    );
  }
  return (
    <ComposerAccessNotice
      gate={gate}
      onSignup={onSignup}
      message={
        gate.block === "billing" ? billingQuery.data?.message ?? undefined : undefined
      }
    />
  );
}
