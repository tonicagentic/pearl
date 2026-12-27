import { useMemo } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { useFinanceQuery as useQuery } from "@/src/offline/finance-query";
import { FileTextIcon, LandmarkIcon, ListChecksIcon } from "@/components/ui/icons";
import { useCSSVariable } from "uniwind";

import {
  FinanceButton as Button, AmountRow, FINANCE_GUTTER, FinanceCard, FinanceEmpty, FinanceHeadline, FinanceIcon, FinanceRow, FinanceSection, money,
} from "@/components/finances/finance-ui";
import { computeNetBalance } from "@/components/finances/finances-overview-cards";
import {
  ScreenChrome,
  type ScreenChromeAction,
} from "@/components/navigation/screen-chrome";
import { ErrorState } from "@/components/ui/error-state";
import { useFinancePush } from "@/components/finances/finance-navigation";
import { hubListContentBottom } from "@/components/ui/hub-list-padding";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { RetryBanner } from "@/components/ui/retry-banner";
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

const FINANCES_STALE_MS = 30_000;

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
        title: "Credit & loans",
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
        systemImage: "building.columns",
        icon: LandmarkIcon,
        onPress: () => openFinance("/finances/connections"),
      },
    ],
    [openFinance],
  );

  const reviewTotal = accounts.reduce((n, a) => n + (a.unclearedCount ?? 0), 0);
  const reviewAccount = accounts.find(a => a.unclearedCount > 0) ?? accounts[0];

  const showOfflineEmpty =
    offline && !accountsQuery.data && !accountsQuery.isFetching;
  const showError =
    showQueryErrorBanner(offline, accountsQuery.error) && !accountsQuery.data;

  return (
    <ScreenChrome title="Accounts" leading="back" actions={actions}>
      <ScrollView
        style={{ flex: 1, backgroundColor }}
        contentContainerStyle={{
          paddingHorizontal: FINANCE_GUTTER,
          paddingTop: 8,
          paddingBottom: hubListContentBottom({ withFab: false }),
          gap: 24,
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
            <FinanceCard>
              <FinanceHeadline label="Net balance" value={money(netWorth)} />
              <View className="gap-2">
                <AmountRow label="Assets" value={money(totals.assets)} />
                <AmountRow label="Debt" value={money(totals.liabilities ?? 0)} />
              </View>
            </FinanceCard>

            {sections.length === 0 ? (
              <FinanceCard flush>
                <FinanceEmpty title="No accounts yet" detail="Connect a bank to see your balances.">
                  <Button label="Connect bank" size="sm" onPress={() => openFinance("/finances/connections")} />
                </FinanceEmpty>
              </FinanceCard>
            ) : (
              <>
                {sections.map((section) => (
                  <FinanceSection key={section.key} title={section.title}
                    detail={section.total !== null && section.items.length > 1 && section.items.every(a => a.currency === "USD")
                      ? money(section.total) : undefined}>
                    <FinanceCard flush>
                      {section.items.map((account, idx) => {
                        const balance = account.balanceLabel ?? money(account.balance);
                        return (
                          <FinanceRow key={account.id} divider={idx > 0} title={account.name}
                            subtitle={account.balanceWarning || account.institutionName || account.sourceLabel}
                            value={balance}
                            valueDetail={account.inboxCount > 0 ? `${account.inboxCount} uncategorized` : null}
                            accessibilityLabel={`${account.name}, ${balance}`}
                            onPress={() => openFinance("/finances/transactions", account.id)} />
                        );
                      })}
                    </FinanceCard>
                  </FinanceSection>
                ))}
                <FinanceCard flush>
                  <FinanceRow title="Review transactions" leading={<FinanceIcon icon={ListChecksIcon} />}
                    subtitle={reviewTotal ? `${reviewTotal} to review` : "All caught up"}
                    onPress={() => openFinance("/finances/reconcile?tab=review", reviewAccount?.id)} />
                  <FinanceRow divider title="Statements" leading={<FinanceIcon icon={FileTextIcon} />}
                    subtitle="Match transactions to bank statements"
                    onPress={() => openFinance("/finances/reconcile?tab=statements", accounts[0]?.id)} />
                </FinanceCard>
              </>
            )}
          </>
        )}
      </ScrollView>
    </ScreenChrome>
  );
}
