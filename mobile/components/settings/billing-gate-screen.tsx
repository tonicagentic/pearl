import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Platform, View } from "react-native";

import { AppleSubscriptionDisclosure } from "@/components/billing/apple-subscription-disclosure";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import {
  fetchBillingStatus,
  startBillingCheckout,
  type MobileBillingStatus,
} from "@/src/billing-client";
import { purchaseAppleSubscription, restoreApplePurchases } from "@/src/iap";
import { openWebUrlExternally } from "@/src/open-web-url";

function formatCapUsd(cents: number): string {
  const rounded = Math.max(0, Math.round(cents));
  const dollars = Math.floor(rounded / 100);
  const remainder = rounded % 100;
  if (remainder === 0) return `$${dollars}`;
  return `$${dollars}.${String(remainder).padStart(2, "0")}`;
}

function trialCapFallback(status: MobileBillingStatus | null): string {
  const cents = status?.trialCapCents;
  const amount =
    typeof cents === "number" && Number.isFinite(cents)
      ? `${formatCapUsd(cents)} `
      : "";
  return `You used this month’s ${amount}fair-use allowance. Subscribe for higher limits and the full model catalog, or wait until next month.`;
}

/**
 * Subscribe / trial-ended empty state for the chats surface. Keeps Profile and
 * other home tabs reachable — it is not a full-app lock screen.
 */
export function BillingGateScreen({
  onReady,
}: {
  readonly onReady: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [polling, setPolling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<MobileBillingStatus | null>(null);

  const checkStatus = useCallback(async () => {
    const next = await fetchBillingStatus();
    setStatus(next);
    if (!next || !next.enabled || next.exempt || next.allowed) {
      onReady();
      return true;
    }
    return false;
  }, [onReady]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        if (await checkStatus()) {
          return;
        }
      } catch {
        if (!cancelled) {
          setError("Could not check billing status.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [checkStatus]);

  useEffect(() => {
    if (!polling) {
      return;
    }
    let cancelled = false;
    const timer = setInterval(() => {
      void (async () => {
        try {
          if (cancelled) return;
          if (await checkStatus()) {
            setPolling(false);
          }
        } catch {
          // keep polling
        }
      })();
    }, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [checkStatus, polling]);

  const trialEnded =
    status?.reason === "trial_cap_reached" ||
    (status?.trial === true && status.allowed === false);

  const capReached = status?.reason === "cap_reached";

  const subscribe = async () => {
    setPending(true);
    setError(null);
    try {
      if (Platform.OS === "ios") {
        await purchaseAppleSubscription();
        if (await checkStatus()) {
          return;
        }
        setPolling(true);
      } else {
        const url = await startBillingCheckout();
        openWebUrlExternally(url);
        setPolling(true);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPending(false);
    }
  };

  const restore = async () => {
    setRestoring(true);
    setError(null);
    try {
      await restoreApplePurchases();
      await checkStatus();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRestoring(false);
    }
  };

  return (
    <View className="flex-1 justify-center gap-4 px-6">
      {trialEnded ? (
        <>
          <Text variant="title">Monthly allowance used</Text>
          <Text variant="body" tone="muted" className="leading-[22px]">
            {status?.message ?? trialCapFallback(status)}
          </Text>
          {Platform.OS === "ios" ? (
            <>
              <Button
                testID="e2e-billing-upgrade"
                label="Upgrade"
                loading={pending}
                loadingLabel="Purchasing…"
                onPress={() => void subscribe()}
              />
              <AppleSubscriptionDisclosure />
            </>
          ) : (
            <>
              <Text variant="secondary" tone="muted" className="leading-[20px]">
                Pearl Monthly: $29.99 · $10 included · prepaid packs or card
                overage with a $100 spend cap.
              </Text>
              <Button
                testID="e2e-billing-upgrade"
                label="Upgrade with Stripe"
                loading={pending}
                loadingLabel="Opening Stripe…"
                onPress={() => void subscribe()}
              />
            </>
          )}
        </>
      ) : capReached && status?.paymentProvider === "apple" ? (
        <>
          <Text variant="title">Usage allowance used</Text>
          <Text variant="body" tone="muted" className="leading-[22px]">
            Buy App Store usage credits in Profile → Billing, or wait until the
            period resets.
          </Text>
        </>
      ) : (
        <>
          <Text variant="title">Subscribe to Pearl</Text>
          <Text variant="body" tone="muted" className="leading-[22px]">
            {Platform.OS === "ios"
              ? "$29.99/mo via the App Store includes $10 of usage. Buy App Store credit packs when you need more."
              : "$29.99/mo includes $10 of usage. Overage bills to your card up to a $100 spend cap you can raise in Settings."}
          </Text>
          <Button
            testID="e2e-billing-subscribe"
            label={Platform.OS === "ios" ? "Subscribe" : "Continue to Stripe"}
            loading={pending}
            loadingLabel={
              Platform.OS === "ios" ? "Purchasing…" : "Opening Stripe…"
            }
            onPress={() => void subscribe()}
          />
          {Platform.OS === "ios" ? (
            <>
              <Button
                testID="e2e-billing-restore"
                label="Restore purchases"
                variant="secondary"
                loading={restoring}
                loadingLabel="Restoring…"
                onPress={() => void restore()}
              />
              <AppleSubscriptionDisclosure />
            </>
          ) : null}
          {polling ? (
            <View className="flex-row items-center gap-2">
              <ActivityIndicator />
              <Text
                accessibilityLabel={
                  Platform.OS === "ios"
                    ? "Confirming purchase…"
                    : "Waiting for payment to confirm…"
                }
                variant="secondary"
              >
                {Platform.OS === "ios"
                  ? "Confirming purchase…"
                  : "Waiting for payment to confirm…"}
              </Text>
            </View>
          ) : null}
        </>
      )}
      {error ? (
        <Text
          testID="e2e-billing-error"
          variant="secondary"
          tone="destructive"
          accessibilityRole="alert"
          accessibilityLabel={error}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}
