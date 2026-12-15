import { useState } from "react";
import { Alert, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { parseDollarInput, validBillDate } from "@/lib/finance/report-policy";
import type { CategoryGroup, FinanceAccount, FinancesTransaction } from "@/src/finances-client";
import { invalidateFinanceQueries } from "@/src/finance-invalidation";
import { saveFinance } from "@/src/offline/finance";
import { FinanceTargetPicker } from "./finance-target-picker";

export function ManualTransaction({ accounts, groups, row, initialAccount, onDone }: {
  accounts: FinanceAccount[];
  groups: CategoryGroup[];
  row?: FinancesTransaction;
  initialAccount?: string;
  onDone: () => void;
}) {
  const client = useQueryClient();
  const [accountId, setAccount] = useState(row?.account?.id ?? initialAccount ?? (accounts.length === 1 ? accounts[0].id : ""));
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
        if (!accountId || !value || !date || !validBillDate(date)) throw new Error("Choose an account, a valid date and a positive amount.");
        const data = { amount: value, type, date, memo };
        if (row) saveFinance("transaction.correct", data, row.id, row);
        else saveFinance("transaction.create", { ...data, accountId, categoryId: type === "expense" && categoryId || null });
      }
      onDone();
      void invalidateFinanceQueries(client);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t save this entry.");
    }
  }
  return (
    <View className="gap-3 rounded-2xl border border-border p-4">
      <Text weight="semibold">{row ? "Correct manual entry" : "New manual entry"}</Text>
      {!row && <FinanceTargetPicker label="Account" value={accountId} options={accounts} onChange={setAccount} emptyLabel="Choose account" />}
      <View className="flex-row gap-2">
        {["expense", "income"].map(kind => <Button key={kind} size="sm" label={kind === "income" ? "Income" : "Expense"}
          variant={type === kind ? "primary" : "secondary"} onPress={() => setType(kind)} />)}
      </View>
      <TextField size="compact" accessibilityLabel="Amount" placeholder="Amount" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
      <TextField size="compact" accessibilityLabel="Entry date" placeholder="YYYY-MM-DD" value={date} onChangeText={setDate} />
      <TextField size="compact" accessibilityLabel="Memo" placeholder="Memo" value={memo} onChangeText={setMemo} />
      {!row && type === "expense" && <FinanceTargetPicker label="Category" value={categoryId} onChange={setCategory} emptyLabel="Inbox"
        options={groups.flatMap(g => g.categories.map(c => ({ ...c, groupName: g.name })))} />}
      {error ? <Text tone="destructive" accessibilityRole="alert">{error}</Text> : null}
      <Button label="Save entry" onPress={() => save()} />
      {row && <Button variant="ghost" label="Delete entry" onPress={() => Alert.alert("Delete manual entry?", "This removes it from your ledger.", [
        { text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => save(true) },
      ])} />}
      <Button label="Cancel" variant="secondary" onPress={onDone} />
    </View>
  );
}
