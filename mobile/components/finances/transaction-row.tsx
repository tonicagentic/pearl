import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import { formatReportMoney } from "@/lib/finance/report-policy";
import type { FinancesTransaction } from "@/src/finances-client";
import { FinanceDivider, financeDate, tabular, useFinanceFill } from "./finance-ui";

export function transactionTitle(row: FinancesTransaction) {
  return row.merchant?.name.trim() || row.memo?.trim() || "Transaction";
}

export function transactionAmount(row: FinancesTransaction) {
  return row.amountLabel ?? formatReportMoney(row.amount, { signed: true, currency: row.currency });
}

export function transactionStatus(status: FinancesTransaction["status"]) {
  switch (status) {
    case "pending": return "Pending";
    case "inbox": return "Uncategorized";
    case "categorized": return "Needs review";
    case "cleared": return "Reviewed";
    default: return "Unknown";
  }
}

export function transactionCategory(row: FinancesTransaction) {
  if (row.status === "inbox" || !row.category || row.category.slug === "uncategorized") return "Uncategorized";
  return row.category.name;
}

export function TransactionRow({ row, onPress, showDate = false, showAccount = true, showBalance = false, divider = false, flush = false }: {
  flush?: boolean;
  row: FinancesTransaction;
  onPress: () => void;
  showDate?: boolean;
  showAccount?: boolean;
  showBalance?: boolean;
  divider?: boolean;
}) {
  const fill = useFinanceFill();
  const title = transactionTitle(row);
  const amount = transactionAmount(row);
  const subtitle = [
    showDate ? financeDate(row.date) : null,
    row.localPending ? "Waiting to sync" : row.status === "pending" ? "Pending" : null,
    row.counterpartyAccount ? `Transfer to ${row.counterpartyAccount.name}`
      : row.transferPairId ? "Transfer" : transactionCategory(row),
    showAccount ? row.account?.name : null,
  ].filter(Boolean).join(" · ");
  return (
    <View>
      {divider ? <FinanceDivider inset={flush ? 48 : 64} /> : null}
      <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${amount}`} accessibilityHint={subtitle}
        onPress={onPress} className={`flex-row items-center gap-3 py-3 active:opacity-60 ${flush ? "" : "px-4"}`}>
        <View className="size-9 items-center justify-center rounded-full" style={{ backgroundColor: fill }}>
          <Text variant="secondary" weight="semibold">{title.charAt(0).toUpperCase()}</Text>
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="detail" weight="medium" numberOfLines={1}>{title}</Text>
          <Text variant="secondary" numberOfLines={1}>{subtitle}</Text>
        </View>
        <View className="items-end gap-0.5">
          <Text variant="detail" weight="medium" style={tabular}
            className={row.amount > 0 ? "text-success" : undefined}>{amount}</Text>
          {showBalance && row.balanceAfterLabel ? (
            <Text variant="caption" style={tabular}>Balance {row.balanceAfterLabel}</Text>
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}
