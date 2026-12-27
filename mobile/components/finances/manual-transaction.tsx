import { useState } from "react";
import { View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { parseDollarInput, validBillDate } from "@/lib/finance/report-policy";
import type { CategoryGroup, FinanceAccount, FinancesTransaction } from "@/src/finances-client";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { saveFinance } from "@/src/offline/finance";
import { FinanceTargetPicker } from "./finance-target-picker";
import { FinanceButton as Button, FinanceDateField, SegmentedControl, confirmAction } from "./finance-ui";

export function ManualTransaction({ accounts, groups, row, initialAccount, onDone }: {
  accounts: FinanceAccount[];
  groups: CategoryGroup[];
  row?: FinancesTransaction;
  initialAccount?: string;
  onDone: () => void;
}) {
  const client = useQueryClient();
  const [chosen, setAccount] = useState(row?.account?.id ?? initialAccount ?? "");
  // Accounts may still be loading when the form opens.
  const accountId = chosen || (accounts.length === 1 ? accounts[0].id : "");
  const [categoryId, setCategory] = useState(row?.category?.id ?? "");
  const [type, setType] = useState(row?.type ?? "expense");
  const [memo, setMemo] = useState(row?.memo ?? "");
  const [amount, setAmount] = useState(row ? String(Math.abs(row.amount)) : "");
  const [date, setDate] = useState(() => {
    const today = new Date();
    return row?.date.slice(0, 10) ?? new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  });
  const [error, setError] = useState("");
  function save(remove = false) {
    try {
      if (remove && row) saveFinance("transaction.delete", {}, row.id, row);
      else {
        const value = parseDollarInput(amount);
        if (!accountId || !value || !date || !validBillDate(date)) throw new Error("Choose an account, a date, and an amount.");
        const data = { amount: value, type, date, memo };
        if (row) saveFinance("transaction.correct", data, row.id, row);
        else saveFinance("transaction.create", { ...data, accountId, categoryId: type === "expense" && categoryId || null });
      }
      onDone();
      void invalidateFinanceQueries(client);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t save this transaction.");
    }
  }
  return (
    <View className="gap-4">
      <SegmentedControl value={type} onChange={setType}
        options={[{ value: "expense", label: "Expense" }, { value: "income", label: "Income" }]} />
      <TextField size="compact" label="Amount" accessibilityLabel="Amount" placeholder="0.00"
        keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
      <TextField size="compact" label="Description" accessibilityLabel="Description" placeholder="What was this for?"
        value={memo} onChangeText={setMemo} />
      <FinanceDateField label="Date" value={date} onChange={setDate} />
      {!row && <FinanceTargetPicker label="Account" value={accountId} options={accounts} onChange={setAccount}
        emptyLabel="Choose an account" allowEmpty={false} />}
      {!row && type === "expense" && <FinanceTargetPicker label="Category" value={categoryId} onChange={setCategory}
        emptyLabel="Uncategorized"
        options={groups.filter(g => g.kind !== "inbox").flatMap(g => g.categories.filter(c => c.slug !== "uncategorized")
          .map(c => ({ ...c, groupName: g.name })))} />}
      {error ? <Text variant="secondary" tone="destructive" accessibilityRole="alert">{error}</Text> : null}
      <Button label={row ? "Save changes" : "Add transaction"} onPress={() => save()} />
      {row && <Button variant="ghost" label="Delete transaction" onPress={() =>
        confirmAction("Delete transaction?", "This removes it from your records.", "Delete", () => save(true))} />}
    </View>
  );
}
