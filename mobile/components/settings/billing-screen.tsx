import { useCallback, useEffect, useState } from "react";
import { Platform } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";

// RN form so Maestro can hit Upgrade / packs by testID (SwiftUI Form Host
// often omits accessibilityIdentifier from the XCTest tree).
import {
  SettingsButton,
  SettingsField,
  SettingsForm,
  SettingsFormText,
  SettingsLabeledValue,
  SettingsSection,
} from "@/components/ui/settings-form";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingCenter } from "@/components/ui/loading-center";
import {
  fetchBillingStatus,
  startBillingCheckout,
  startBillingPortal,
  updateUsageCap,
  type MobileBillingStatus,
} from "@/src/billing-client";
import {
  DOMAIN_LIST_STALE_MS,
  queryErrorMessage,
  queryKeys,
} from "@/src/query-client";
import { AppleSubscriptionDisclosure } from "@/components/billing/apple-subscription-disclosure";
import {
  manageAppleSubscription,
  purchaseAppleSubscription,
  purchaseAppleUsagePack,
  restoreApplePurchases,
} from "@/src/iap";
import { APPLE_USAGE_PACKS } from "@/src/iap-products";
import { openWebUrlExternally } from "@/src/open-web-url";
import { formatSpendCents } from "@/src/usage-client";

const SOURCE_LABELS: Record<string, string> = {
  model: "Models",
  web_search: "Exa Search",
  exa_agent: "Exa research",
  sandbox: "Sandboxes",
  image: "Images",
};

const MAX_CAP_CENTS = 1_000_000_00;

function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

function planLabel(status: MobileBillingStatus): string {
  if (!status.enabled) return "Off";
  if (status.exempt) return "Free pass";
  if (status.trial) {
    return status.reason === "trial_cap_reached"
      ? "Free plan (cap reached)"
      : "Free plan";
  }
  if (status.needsCheckout) return "Not subscribed";
  if (status.reason === "payment_failed") return "Payment failed";
  if (status.reason === "cap_reached") return "Cap reached";
  if (status.paymentProvider === "apple") return "Subscribed (Apple)";
  return "Subscribed";
}

function formatReset(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function planSummary(status: MobileBillingStatus): string {
  if (!status.enabled) return "Billing is off on this host.";
  if (status.exempt) return "This account has a free pass and is not invoiced.";
  const reset = formatReset(status.periodEnd);
  const resetSentence = reset ? ` Resets ${reset}.` : "";
  if (status.trial) {
    const cap =
      status.usageCapCents != null
        ? formatSpendCents(status.usageCapCents)
        : "$20";
    return `Free plan — ${cap}/mo included allowance (not billed). Upgrade to Pearl Monthly for higher limits.${resetSentence}`;
  }
  if (status.paymentProvider === "apple") {
    return status.hasExtendedUsageBilling
      ? `Apple subscription ($29.99/mo) with extended usage billing.${resetSentence}`
      : `Apple subscription is $29.99/mo with $10 included. Buy App Store credit packs when you need more.${resetSentence}`;
  }
  return `Subscription is $29.99/mo with $10 included; overage up to your spend cap.${resetSentence}`;
}

/**
 * Profile → Billing. Plan, this period's spend, the usage cap, and the
 * payment method. iOS uses StoreKit; Stripe checkout stays on Android/web.
 */
export function BillingScreen() {
  const queryClient = useQueryClient();
  const billingQuery = useQuery({
    queryKey: queryKeys.billingStatus,
    queryFn: fetchBillingStatus,
    staleTime: DOMAIN_LIST_STALE_MS,
  });
  const status = billingQuery.data ?? null;
  const loading = billingQuery.isPending;
  const retrying = billingQuery.isRefetching;
  const [actionError, setActionError] = useState<string | null>(null);
  const error =
    actionError ??
    (billingQuery.error
      ? queryErrorMessage(billingQuery.error, "Could not load billing.")
      : !billingQuery.isPending && !status
        ? "Could not load billing."
        : null);
  const setError = setActionError;
  const [hint, setHint] = useState<string | null>(null);
  const [pending, setPending] = useState<
    "cap" | "checkout" | "portal" | "restore" | "pack" | null
  >(null);
  const [capDollars, setCapDollars] = useState(() =>
    status?.usageCapCents != null
      ? (status.usageCapCents / 100).toFixed(2)
      : "",
  );

  useEffect(() => {
    if (status?.usageCapCents != null) {
      setCapDollars((status.usageCapCents / 100).toFixed(2));
    }
  }, [status?.usageCapCents]);

  const refresh = useCallback(async () => {
    const next = await fetchBillingStatus();
    queryClient.setQueryData(queryKeys.billingStatus, next);
    if (!next) {
      setActionError("Could not load billing.");
      return;
    }
    setActionError(null);
    if (next.usageCapCents != null) {
      setCapDollars((next.usageCapCents / 100).toFixed(2));
    }
  }, [queryClient]);

  const subscribe = useCallback(async () => {
    if (pending) return;
    setPending("checkout");
    setError(null);
    setHint(null);
    try {
      if (Platform.OS === "ios") {
        await purchaseAppleSubscription();
        await refresh();
        setHint("Subscription active.");
      } else {
        openWebUrlExternally(await startBillingCheckout());
      }
    } catch (cause) {
      setHint(null);
      setError(cause instanceof Error ? cause.message : "Could not start checkout.");
    } finally {
      setPending(null);
    }
  }, [pending, refresh]);

  const restore = useCallback(async () => {
    if (pending || Platform.OS !== "ios") return;
    setPending("restore");
    setError(null);
    setHint(null);
    try {
      const count = await restoreApplePurchases();
      await refresh();
      setHint(count > 0 ? "Purchases restored." : "No active Apple subscription found.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not restore purchases.",
      );
    } finally {
      setPending(null);
    }
  }, [pending, refresh]);

  const buyPack = useCallback(
    async (productId: string) => {
      if (pending || Platform.OS !== "ios") return;
      setPending("pack");
      setError(null);
      setHint(null);
      try {
        await purchaseAppleUsagePack(productId);
        await refresh();
        setHint("Usage credits added.");
      } catch (cause) {
        setHint(null);
        setError(
          cause instanceof Error ? cause.message : "Could not buy usage credits.",
        );
      } finally {
        setPending(null);
      }
    },
    [pending, refresh],
  );

  const managePayment = useCallback(async () => {
    if (pending) return;
    setPending("portal");
    setError(null);
    try {
      if (status?.paymentProvider === "apple") {
        await manageAppleSubscription();
      } else {
        openWebUrlExternally(await startBillingPortal());
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not open billing portal.",
      );
    } finally {
      setPending(null);
    }
  }, [pending, status?.paymentProvider]);

  const saveCap = useCallback(async () => {
    if (pending) return;
    setHint(null);
    setError(null);
    const dollars = Number(capDollars);
    if (!Number.isFinite(dollars) || dollars < 0) {
      setError("Enter a dollar amount.");
      return;
    }
    const cents = Math.round(dollars * 100);
    if (cents > MAX_CAP_CENTS) {
      setError("Cap must be $1,000,000 or less.");
      return;
    }
    setPending("cap");
    try {
      await updateUsageCap(cents);
      await refresh();
      setHint("Saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update spend cap.");
    } finally {
      setPending(null);
    }
  }, [capDollars, pending, refresh]);

  const retry = useCallback(async () => {
    setActionError(null);
    await billingQuery.refetch();
  }, [billingQuery]);

  if (loading && !status) {
    return <LoadingCenter />;
  }

  if (!status) {
    return (
      <SettingsForm>
        <ErrorState
          title="Could not load billing"
          message={error ?? "Could not load billing."}
          onRetry={() => void retry()}
          retrying={retrying}
        />
      </SettingsForm>
    );
  }

  const canManageCap =
    status.canManageCap === true ||
    (status.canManageCap !== false &&
      status.enabled &&
      !status.exempt &&
      !status.trial &&
      !status.needsCheckout &&
      Boolean(status.hasExtendedUsageBilling) &&
      status.paymentProvider !== "apple");

  const showApplePacks =
    Platform.OS === "ios" &&
    status.enabled &&
    !status.exempt &&
    (status.hasAppleSubscription || status.paymentProvider === "apple") &&
    !status.needsCheckout;

  const showSubscribe =
    status.enabled &&
    !status.exempt &&
    (status.needsCheckout || status.trial);

  return (
    <SettingsForm>
      <SettingsSection
        title="Plan"
        footer={
          <SettingsFormText tone="secondary">{planSummary(status)}</SettingsFormText>
        }
      >
        <SettingsLabeledValue label="Status" value={planLabel(status)} />
        <SettingsLabeledValue
          label="Spent"
          value={formatSpendCents(status.spentCents)}
        />
        {!status.exempt && status.usageCapCents != null ? (
          <SettingsLabeledValue
            label="Cap"
            value={formatSpendCents(status.usageCapCents)}
          />
        ) : null}
        {!status.exempt && status.remainingCents != null ? (
          <SettingsLabeledValue
            label="Remaining"
            value={formatSpendCents(status.remainingCents)}
          />
        ) : null}
        {status.prepaidCreditCents != null && status.prepaidCreditCents > 0 ? (
          <SettingsLabeledValue
            label="Prepaid credits"
            value={formatSpendCents(status.prepaidCreditCents)}
          />
        ) : null}
      </SettingsSection>

      {status.bySource.length > 0 ? (
        <SettingsSection title="This period">
          {status.bySource.map((row) => (
            <SettingsLabeledValue
              key={row.source}
              label={sourceLabel(row.source)}
              value={formatSpendCents(row.costCents)}
            />
          ))}
        </SettingsSection>
      ) : null}

      {status.exempt ? (
        <SettingsSection
          title="Billing exempt"
          footer={
            <SettingsFormText tone="secondary">
              This account has a free pass and is not invoiced. Subscribe,
              credit packs, and spend-cap controls are hidden so Friend-trial
              and paid flows can be tested on a non-exempt account instead.
            </SettingsFormText>
          }
        >
          <SettingsLabeledValue label="Invoicing" value="Exempt" />
        </SettingsSection>
      ) : null}

      {status.trial ? (
        <SettingsSection
          title="Plans"
          footer={
            <SettingsFormText tone="secondary">
              Free plan: $20/mo soft cap, not billed. Pearl Monthly: $29.99/mo
              with $10 included — then prepaid packs (iOS) or a card with a
              $100 default spend cap.
            </SettingsFormText>
          }
        >
          <SettingsLabeledValue label="Current" value="Free plan" />
          <SettingsLabeledValue
            label="Pearl Monthly"
            value="$29.99/mo"
          />
        </SettingsSection>
      ) : null}

      {showSubscribe ? (
        <SettingsSection
          footer={
            Platform.OS === "ios" ? (
              <AppleSubscriptionDisclosure />
            ) : (
              <SettingsFormText tone="secondary">
                $29.99/mo includes $10 of usage. Overage bills to your card up
                to a $100 spend cap you can raise in Settings.
              </SettingsFormText>
            )
          }
        >
          <SettingsButton
            testID={
              status.trial ? "e2e-billing-upgrade" : "e2e-billing-subscribe"
            }
            disabled={pending !== null}
            label={
              pending === "checkout"
                ? Platform.OS === "ios"
                  ? "Purchasing…"
                  : "Opening Stripe…"
                : status.trial
                  ? Platform.OS === "ios"
                    ? "Upgrade"
                    : "Upgrade with Stripe"
                  : Platform.OS === "ios"
                    ? "Subscribe"
                    : "Continue to Stripe"
            }
            onPress={() => void subscribe()}
          />
          {Platform.OS === "ios" ? (
            <SettingsButton
              testID="e2e-billing-restore"
              disabled={pending !== null}
              label={pending === "restore" ? "Restoring…" : "Restore purchases"}
              onPress={() => void restore()}
            />
          ) : null}
        </SettingsSection>
      ) : null}

      {showApplePacks ? (
        <SettingsSection
          title="Usage credits"
          footer={
            <SettingsFormText tone="secondary">
              Buy App Store credit packs when you hit the included allowance.
            </SettingsFormText>
          }
        >
          {APPLE_USAGE_PACKS.map((pack) => (
            <SettingsButton
              key={pack.productId}
              testID={
                pack.productId === "pearl_usage_10"
                  ? "e2e-billing-pack-10"
                  : pack.productId === "pearl_usage_25"
                    ? "e2e-billing-pack-25"
                    : "e2e-billing-pack-50"
              }
              disabled={pending !== null}
              label={
                pending === "pack" ? "Purchasing…" : pack.label
              }
              onPress={() => void buyPack(pack.productId)}
            />
          ))}
        </SettingsSection>
      ) : null}

      {canManageCap ? (
        <SettingsSection
          title="Usage cap"
          footer={
            <SettingsFormText tone="secondary">
              Pearl stops when spend for this period reaches this amount.
            </SettingsFormText>
          }
        >
          <SettingsField
            label="Cap (USD)"
            onChangeText={(value) => {
              setCapDollars(value);
              setHint(null);
              setError(null);
            }}
            placeholder="100.00"
            value={capDollars}
          />
          <SettingsButton
            disabled={pending !== null}
            label={pending === "cap" ? "Saving…" : "Save cap"}
            onPress={() => void saveCap()}
          />
        </SettingsSection>
      ) : null}

      {status.hasPortal || status.paymentProvider === "apple" ? (
        <SettingsSection>
          <SettingsButton
            testID="e2e-billing-manage"
            disabled={pending !== null}
            label={
              pending === "portal"
                ? "Opening…"
                : status.paymentProvider === "apple"
                  ? "Manage subscription"
                  : "Manage payment method"
            }
            onPress={() => void managePayment()}
          />
          {Platform.OS === "ios" && status.paymentProvider === "apple" ? (
            <SettingsButton
              testID="e2e-billing-restore"
              disabled={pending !== null}
              label={pending === "restore" ? "Restoring…" : "Restore purchases"}
              onPress={() => void restore()}
            />
          ) : null}
        </SettingsSection>
      ) : null}

      {status.message && !status.allowed && !status.exempt ? (
        <SettingsFormText tone="secondary">{status.message}</SettingsFormText>
      ) : null}
      {hint ? (
        <SettingsFormText
          tone="secondary"
          accessibilityLabel={hint}
          testID="e2e-billing-hint"
        >
          {hint}
        </SettingsFormText>
      ) : null}
      {error ? (
        <SettingsFormText
          tone="destructive"
          accessibilityLabel={error}
          testID="e2e-billing-error"
        >
          {error}
        </SettingsFormText>
      ) : null}
    </SettingsForm>
  );
}
