import { useMemo } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import { ChevronRightIcon, PlusIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import {
  computeNetBalance,
  moneyCompact,
} from "@/components/finances/finances-overview-cards";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import { ErrorState } from "@/components/ui/error-state";
import { useFinancePush } from "@/components/finances/finance-navigation";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { Icon } from "@/components/ui/icon";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
import { Text } from "@/components/ui/text";
import {
  fetchFinanceAccounts,
  type FinanceAccount,
} from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";

const FINANCES_STALE_MS = 5 * 60_000;

interface AccountGroupSection {
  readonly key: string;
  readonly title: string;
  readonly items: readonly FinanceAccount[];
  readonly total: number | null;
}

function sumBalances(items: readonly FinanceAccount[]): number | null {
  let hasNumeric = false;
  let total = 0;
  for (const a of items) {
    if (a.currency !== "USD") continue;
    if (typeof a.balance === "number" && Number.isFinite(a.balance)) {
      hasNumeric = true;
      total += a.balance;
    }
  }
  return hasNumeric ? total : null;
}

/** True Accounts screen: Net worth summary + grouped Cash / Investments / Credit & Loans. */
export function FinancesAccountsListScreen() {
  const openFinance = useFinancePush();
  const { offline } = useNetworkStatus();
  const backgroundColor = useCSSVariable("--color-background") as
    | string
    | undefined;

  const accountsQuery = useQuery({
    queryKey: queryKeys.financesAccounts,
    queryFn: fetchFinanceAccounts,
    staleTime: FINANCES_STALE_MS,
  });

  const accounts = useMemo(() => accountsQuery.data?.accounts ?? [], [accountsQuery.data]);
  const netWorth = useMemo(() => computeNetBalance(accounts), [accounts]);

  const sections = useMemo<readonly AccountGroupSection[]>(() => {
    const cash = accounts.filter((a) => a.type === "bank");
    const investments = accounts.filter((a) => a.type === "brokerage");
    const creditAndLoans = accounts.filter(
      (a) => a.type === "credit" || a.type === "loan",
    );
    const other = accounts.filter(
      (a) =>
        a.type !== "bank" &&
        a.type !== "brokerage" &&
        a.type !== "credit" &&
        a.type !== "loan",
    );

    const groups: AccountGroupSection[] = [];
    if (cash.length > 0) {
      groups.push({
        key: "cash",
        title: "Cash",
        items: cash,
        total: sumBalances(cash),
      });
    }
    if (investments.length > 0) {
      groups.push({
        key: "investments",
        title: "Investments",
        items: investments,
        total: sumBalances(investments),
      });
    }
    if (creditAndLoans.length > 0) {
      groups.push({
        key: "credit-loans",
        title: "Credit & Loans",
        items: creditAndLoans,
        total: sumBalances(creditAndLoans),
      });
    }
    if (other.length > 0) {
      groups.push({
        key: "other",
        title: "Other",
        items: other,
        total: sumBalances(other),
      });
    }
    return groups;
  }, [accounts]);

  const totals = useMemo(() => {
    let assets = 0;
    let liabilities = 0;
    let hasAssets = false;
    let hasLiabilities = false;
    for (const a of accounts) {
      if (a.currency !== "USD") continue;
      if (typeof a.balance !== "number" || !Number.isFinite(a.balance)) continue;
      if (a.type === "credit" || a.type === "loan") {
        liabilities += a.balance;
        hasLiabilities = true;
      } else {
        assets += a.balance;
        hasAssets = true;
      }
    }
    return {
      assets: hasAssets ? assets : null,
      liabilities: hasLiabilities ? liabilities : null,
    };
  }, [accounts]);

  const actions = useMemo<readonly ScreenChromeAction[]>(
    () => [
      {
        type: "button",
        label: "Connected banks",
        systemImage: "plus",
        icon: PlusIcon,
        onPress: () => router.push("/settings/money/bank-feeds" as never),
      },
    ],
    [],
  );

  const showOfflineEmpty =
    offline && !accountsQuery.data && !accountsQuery.isFetching;
  const showError =
    showQueryErrorBanner(offline, accountsQuery.error) && !accountsQuery.data;

  return (
    <ScreenChrome title="Accounts" leading="back" actions={actions}>
      <ScrollView
        style={{ flex: 1, backgroundColor }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 8,
          paddingBottom: hubListContentBottom({ withFab: false }),
          gap: 20,
        }}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
      >
        {!showOfflineEmpty ? <OfflineBanner compact className="px-0" /> : null}
        {accountsQuery.data && accountsQuery.isError && !offline && (
          <RetryBanner message="Showing saved balances. Couldn’t refresh accounts." onPress={() => void accountsQuery.refetch()} />
        )}

        {showOfflineEmpty ? (
          <ErrorState variant="offline" compact />
        ) : accountsQuery.isPending ? (
          <ActivityIndicator />
        ) : showError ? (
          <RetryBanner
            message={queryErrorMessage(
              accountsQuery.error,
              "Failed to load accounts.",
            )}
            onPress={() => void accountsQuery.refetch()}
          />
        ) : (
          <>
            {/* Net worth header card */}
            <View className="border-border/50 bg-card gap-3 rounded-[24px] border p-4">
              <View className="gap-0.5">
                <Text variant="secondary" tone="muted" className="text-[14px]">
                  Net account balance · USD
                </Text>
                <Text
                  variant="title"
                  weight="semibold"
                  className="text-[30px] leading-[36px] tabular-nums"
                >
                  {netWorth !== null ? moneyCompact(netWorth) : "—"}
                </Text>
              </View>
              <View className="flex-row gap-4">
                <View className="flex-1 gap-0.5">
                  <Text variant="caption" tone="muted">
                    Assets
                  </Text>
                  <Text variant="body" weight="medium" className="text-[15px]">
                    {totals.assets !== null ? moneyCompact(totals.assets) : "—"}
                  </Text>
                </View>
                <View className="flex-1 gap-0.5">
                  <Text variant="caption" tone="muted">
                    Debt
                  </Text>
                  <Text variant="body" weight="medium" className="text-[15px]">
                    {totals.liabilities !== null
                      ? moneyCompact(totals.liabilities)
                      : "$0"}
                  </Text>
                </View>
              </View>
            </View>

            {/* Grouped account sections */}
            {sections.length === 0 && !accountsQuery.isPending ? (
              <View className="border-border/50 bg-card items-center gap-3 rounded-[24px] border px-4 py-8">
                <Text variant="body" tone="muted" className="text-center">
                  No accounts connected yet.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    router.push("/settings/money/bank-feeds" as never)
                  }
                  className="bg-foreground min-h-11 justify-center rounded-full px-4 py-2 active:opacity-80"
                >
                  <Text
                    variant="secondary"
                    weight="semibold"
                    className="text-background"
                  >
                    Connect bank
                  </Text>
                </Pressable>
              </View>
            ) : (
              sections.map((section) => (
                <View key={section.key} className="gap-2">
                  <View className="flex-row items-baseline justify-between gap-2 pl-4 pr-[38px]">
                    <Text variant="secondary" weight="semibold" tone="muted">
                      {section.title}
                    </Text>
                    {section.total !== null && section.items.every(a => a.currency === "USD") ? (
                      <Text variant="secondary" weight="medium" tone="muted" className="tabular-nums">
                        {moneyCompact(section.total)}
                      </Text>
                    ) : null}
                  </View>

                  <View className="border-border/50 bg-card overflow-hidden rounded-[20px] border">
                    {section.items.map((account, idx) => {
                      const subtitleParts = [
                        account.institutionName || account.sourceLabel || null,
                        account.inboxCount > 0
                          ? `${account.inboxCount} inbox`
                          : null,
                      ].filter(Boolean);

                      return (
                        <View key={account.id}>
                          {idx > 0 ? (
                            <View
                              className="bg-border/60 mx-4"
                              style={{ height: StyleSheet.hairlineWidth }}
                            />
                          ) : null}
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`${account.name}, ${account.balanceLabel ?? ""}`}
                            onPress={() => openFinance("/finances/transactions", account.id)}
                            className="flex-row items-center justify-between gap-3 px-4 py-3.5 active:bg-muted/50"
                          >
                            <View className="min-w-0 flex-1 gap-0.5">
                              <Text
                                variant="body"
                                weight="medium"
                                numberOfLines={1}
                                className="text-[15px] leading-[20px]"
                              >
                                {account.name}
                              </Text>
                              <View className="flex-row flex-wrap items-center gap-2">
                                {subtitleParts.length > 0 ? (
                                  <Text
                                    variant="caption"
                                    tone="muted"
                                    numberOfLines={1}
                                  >
                                    {subtitleParts.join(" · ")}
                                  </Text>
                                ) : null}
                                {account.balanceWarning ? (
                                  <Text variant="caption" tone="muted">{account.balanceWarning}</Text>
                                ) : null}
                                  <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={`Review transactions and statements for ${account.name}`}
                                    hitSlop={6}
                                    onPress={(e) => {
                                      e.stopPropagation();
                                      openFinance("/finances/reconcile", account.id);
                                    }}
                                    className="bg-muted rounded-full px-2 py-1"
                                  >
                                    <Text
                                      variant="caption"
                                      weight="medium"
                                      className="text-[12px] text-muted-foreground"
                                    >
                                      {account.unclearedCount ? `${account.unclearedCount} to review` : "Statements"}
                                    </Text>
                                  </Pressable>
                              </View>
                            </View>

                            <View className="flex-row items-center gap-1.5">
                              <Text
                                variant="body"
                                weight="semibold"
                                className="text-right text-[15px] tabular-nums"
                              >
                                {account.balanceLabel ??
                                  (typeof account.balance === "number"
                                    ? moneyCompact(account.balance)
                                    : "—")}
                              </Text>
                              <Icon
                                as={ChevronRightIcon}
                                className="text-muted-foreground/60 size-4"
                              />
                            </View>
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                </View>
              ))
            )}
          </>
        )}
      </ScrollView>
    </ScreenChrome>
  );
}
