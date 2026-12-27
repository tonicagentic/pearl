import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useCSSVariable } from "uniwind";

import {
  FinancesTransactionList,
  type FinancesTxnListFilters,
} from "@/components/finances/finances-transaction-list";
import { ScreenChrome } from "@/components/navigation/screen-chrome";
import { PlusIcon } from "@/components/ui/icons";
import { useFinanceState } from "@/src/offline/finance-query";
import { useStableHeaderHeight } from "@/src/use-stable-header-height";

function paramOne(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Dedicated Transactions screen with full search and query-param pre-filtering. */
export function FinancesTransactionsScreen() {
  const params = useLocalSearchParams<{
    from?: string | string[];
    to?: string | string[];
    year?: string | string[];
    month?: string | string[];
    categoryId?: string | string[];
    groupId?: string | string[];
    groupName?: string | string[];
    accountId?: string | string[];
    inboxOnly?: string | string[];
    spendOnly?: string | string[];
    entityId?: string | string[];
    q?: string | string[];
  }>();

  const initial: FinancesTxnListFilters = {
    from: paramOne(params.from),
    to: paramOne(params.to),
    year: paramOne(params.year),
    month: paramOne(params.month),
    categoryId: paramOne(params.categoryId),
    groupId: paramOne(params.groupId),
    groupName: paramOne(params.groupName),
    accountId: paramOne(params.accountId),
    inboxOnly: paramOne(params.inboxOnly),
    spendOnly: paramOne(params.spendOnly),
    entityId: paramOne(params.entityId),
    q: paramOne(params.q),
  };
  return <TransactionRegister key={JSON.stringify(initial)} initial={initial} />;
}

function TransactionRegister({ initial }: { readonly initial: FinancesTxnListFilters }) {
  const backgroundColor = useCSSVariable("--color-background") as string | undefined;
  const [filters, setFilters] = useState(initial);
  const headerHeight = useStableHeaderHeight();
  const { ready } = useFinanceState();
  const [adding, setAdding] = useState(false);

  return (
    <ScreenChrome title="Transactions" leading="back" actions={[{ label: "Add transaction", systemImage: "plus",
      icon: PlusIcon, hidden: !ready, onPress: () => setAdding(true) }]}>
      <View style={{ flex: 1, backgroundColor, paddingTop: headerHeight }}>
        <FinancesTransactionList
          filters={filters}
          onFiltersChange={setFilters}
          adding={adding}
          onAdded={() => setAdding(false)}
          contentContainerStyle={{ paddingTop: 4 }}
        />
      </View>
    </ScreenChrome>
  );
}
