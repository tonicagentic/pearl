import { useCallback, useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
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
  startUsagePackCheckout,
  updateUsageCap,
  type MobileBillingStatus,
} from "@/src/billing-client";
import {
  DOMAIN_LIST_STALE_MS,
  queryErrorMessage,
  queryKeys,
} from "@/src/query-client";
import { AppleSubscriptionDisclosure } from "@/components/billing/apple-subscription-disclosure";
import { Card } from "@/components/ui/card";
import { Text } from "@/components/ui/text";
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

function CurrentPlanOverview({
  status,
}: {
  readonly status: MobileBillingStatus;
}) {
  const cap = status.usageCapCents;
  const usedFraction =
    cap != null && cap > 0
      ? Math.min(1, Math.max(0, status.spentCents / cap))
      : 0;
  const reset = formatReset(status.periodEnd);
  const usageDetail = status.exempt
    ? "Billing exempt"
    : cap != null
      ? `${formatSpendCents(status.spentCents)} of ${formatSpendCents(cap)} used`
      : `${formatSpendCents(status.spentCents)} used this period`;

  return (
    <View className="gap-1.5">
      <Text variant="secondary" weight="medium" className="px-1">
        Your plan
      </Text>
      <Card className="gap-4 px-4 py-4">
        <View className="flex-row items-start justify-between gap-3">
          <View className="flex-1 gap-0.5">
            <Text variant="title">{planLabel(status)}</Text>
            <Text variant="secondary" tone="muted">
              {status.trial
                ? "Curated models with automatic routing"
                : status.exempt
                  ? "No usage charges"
                  : "Full model access"}
            </Text>
          </View>
          <View className="rounded-full bg-muted px-2.5 py-1">
            <Text variant="caption" weight="semibold">
              Current
            </Text>
          </View>
        </View>

        {!status.exempt ? (
          <View className="gap-2">
            <View className="h-1.5 overflow-hidden rounded-full bg-muted">
              <View
                className="h-full rounded-full bg-primary"
                style={{ width: `${usedFraction * 100}%` }}
              />
            </View>
            <View className="flex-row justify-between gap-3">
              <Text variant="secondary" tone="muted">
                {usageDetail}
              </Text>
              {reset ? (
                <Text variant="secondary" tone="muted">
                  Resets {reset}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}

        {status.remainingCents != null && !status.exempt ? (
          <View className="flex-row items-baseline justify-between border-t border-border pt-3">
            <Text variant="secondary" tone="muted">
              Remaining
            </Text>
            <Text variant="label" weight="semibold">
              {formatSpendCents(status.remainingCents)}
            </Text>
          </View>
        ) : null}
        {status.prepaidCreditCents != null && status.prepaidCreditCents > 0 ? (
          <View className="flex-row items-baseline justify-between">
            <Text variant="secondary" tone="muted">
              Prepaid credits
            </Text>
            <Text variant="label" weight="semibold">
              {formatSpendCents(status.prepaidCreditCents)}
            </Text>
          </View>
        ) : null}
      </Card>
    </View>
  );
}

function PlanComparison({
  status,
}: {
  readonly status: MobileBillingStatus;
}) {
  const subscriptionPrice = formatSpendCents(
    status.subscriptionPriceCents ?? 2_999,
  );
  const freeAllowance = formatSpendCents(status.trialCapCents ?? 500);
  const paidAllowance = formatSpendCents(status.includedUsageCents ?? 1_000);
  const freeCurrent = status.trial || status.free === true;
  const paidCurrent = !freeCurrent && !status.needsCheckout;
  const rows = [
    { label: "Monthly price", free: "$0", paid: subscriptionPrice },
    { label: "Usage included", free: freeAllowance, paid: paidAllowance },
    { label: "Models", free: "Curated", paid: "Full catalog" },
    { label: "Model choice", free: "Auto", paid: "Auto + manual" },
    { label: "Coding", free: "Basic shell", paid: "Cloud sandbox" },
    { label: "After allowance", free: "Wait for reset", paid: "Keep going" },
  ] as const;

  return (
    <View className="gap-1.5">
      <Text variant="secondary" weight="medium" className="px-1">
        Compare plans
      </Text>
      <Card>
        <View className="flex-row items-end px-3.5 pt-4 pb-3">
          <View style={styles.featureColumn}>
            <Text variant="secondary" tone="muted">
              Features
            </Text>
          </View>
          <PlanHeading label="Free" current={freeCurrent} />
          <PlanHeading label="Pearl" current={paidCurrent} emphasized />
        </View>
        {rows.map((row) => (
          <View
            key={row.label}
            className="flex-row items-center border-t border-border px-3.5 py-3"
          >
            <View style={styles.featureColumn}>
              <Text variant="secondary">{row.label}</Text>
            </View>
            <ComparisonValue value={row.free} />
            <ComparisonValue value={row.paid} emphasized />
          </View>
        ))}
        <View className="border-t border-border px-3.5 py-3">
          <Text variant="caption" tone="muted">
            Pearl Monthly includes higher limits, every available model, and
            cloud Coding workspaces. Free includes lightweight shell and file
            tools.
          </Text>
        </View>
      </Card>
    </View>
  );
}

function PlanHeading({
  label,
  current,
  emphasized = false,
}: {
  readonly label: string;
  readonly current: boolean;
  readonly emphasized?: boolean;
}) {
  return (
    <View style={styles.planColumn} className="items-center gap-1">
      <Text
        variant="secondary"
        weight="semibold"
        tone={emphasized ? "primary" : "default"}
      >
        {label}
      </Text>
      <View className={current ? "rounded-full bg-muted px-2 py-0.5" : "h-5"}>
        {current ? (
          <Text variant="caption" weight="medium">
            Current
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function ComparisonValue({
  value,
  emphasized = false,
}: {
  readonly value: string;
  readonly emphasized?: boolean;
}) {
  return (
    <View style={styles.planColumn}>
      <Text
        variant="caption"
        weight={emphasized ? "semibold" : "regular"}
        tone={emphasized ? "default" : "muted"}
        className="text-center"
      >
        {value}
      </Text>
    </View>
  );
}

function PrimaryBillingButton({
  label,
  onPress,
  disabled,
  testID,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className="min-h-12 items-center justify-center rounded-full bg-primary px-5 active:opacity-80 disabled:opacity-50"
    >
      <Text
        variant="label"
        weight="semibold"
        className="text-primary-foreground"
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  featureColumn: {
    flex: 1.25,
    paddingRight: 6,
  },
  planColumn: {
    flex: 1,
  },
});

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
      if (pending) return;
      setPending("pack");
      setError(null);
      setHint(null);
      try {
        if (Platform.OS === "ios") {
          await purchaseAppleUsagePack(productId);
          await refresh();
          setHint("Usage credits added.");
        } else {
          openWebUrlExternally(await startUsagePackCheckout(productId));
        }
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

  const showPacks =
    status.enabled &&
    !status.exempt &&
    !status.trial &&
    !status.needsCheckout;

  const showSubscribe =
    status.enabled &&
    !status.exempt &&
    (status.needsCheckout || status.trial);

  return (
    <SettingsForm>
      <CurrentPlanOverview status={status} />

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

      {!status.exempt && status.enabled ? (
        <PlanComparison status={status} />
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
          <PrimaryBillingButton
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

      {showPacks ? (
        <SettingsSection
          title="Usage credits"
          footer={
            <SettingsFormText tone="secondary">
              {Platform.OS === "ios"
                ? "Buy App Store credit packs when you need more usage. Credits do not reset monthly."
                : "Buy credit packs through Stripe when you need more usage. Credits do not reset monthly."}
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
