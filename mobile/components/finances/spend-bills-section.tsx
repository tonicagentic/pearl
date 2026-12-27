import { useState } from "react";
import { View } from "react-native";

import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { billCadences } from "@/lib/finance/bill-input";
import { parseDollarInput, validBillDate } from "@/lib/finance/report-policy";
import { createFinanceBill, patchFinanceBill, type MonthSpendBill, type MonthSpendSummary } from "@/src/finances-client";
import { useFinanceState } from "@/src/offline/finance-query";
import { FinanceTargetPicker } from "./finance-target-picker";
import {
  FinanceButton as Button, ChoiceChips, FinanceAddRow, FinanceCard, FinanceDateField, FinanceEmpty, FinanceHeadline,
  FinanceRow, FinanceSection, FinanceSheet, ProgressBar, confirmAction, financeDate, humanize, money,
} from "./finance-ui";

export function cadenceLabel(cadence: string) {
  return billCadences.find((c) => c.value === cadence)?.label ?? humanize(cadence);
}

export function BillFields({
  amount, setAmount, nextDate, setNextDate, cadence, setCadence, categoryId, setCategoryId, options, recurring,
}: {
  amount: string; setAmount: (v: string) => void;
  nextDate: string; setNextDate: (v: string) => void;
  cadence: string; setCadence: (v: string) => void;
  categoryId: string; setCategoryId: (v: string) => void;
  options: { id: string; label: string }[];
  recurring?: boolean;
}) {
  const categories = options.map(({ id, label }) => {
    const [group, ...rest] = label.split(" · ");
    return rest.length ? { id, name: rest.join(" · "), groupName: group } : { id, name: label };
  });
  return <>
    <TextField label="Amount" accessibilityLabel="Amount" size="compact" value={amount} onChangeText={setAmount}
      placeholder="0.00" keyboardType="decimal-pad" />
    <FinanceDateField label={recurring ? "Next due date" : "Next due date (optional)"} value={nextDate}
      onChange={setNextDate} optional={!recurring} />
    <View className="gap-1.5">
      <Text variant="caption" weight="medium" className="px-0.5">Frequency</Text>
      <ChoiceChips options={billCadences.filter((c) => !recurring || c.value !== "one_time")}
        value={cadence} onChange={setCadence} />
    </View>
    <FinanceTargetPicker label="Category" options={categories} value={categoryId} onChange={setCategoryId}
      emptyLabel={recurring ? "No category" : "Choose a category"} allowEmpty={!!recurring} />
  </>;
}

/** Confirmed recurring bills. */
export function SpendBillsSection({ summary, onChanged }: {
  readonly summary: MonthSpendSummary;
  readonly onChanged: () => void;
}) {
  const { offline, ready } = useFinanceState();
  const unavailable = offline && !ready;
  const bills = summary.bills;
  const options = summary.billCategoryOptions ?? [];
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [cadence, setCadence] = useState("monthly");
  const [nextDate, setNextDate] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<MonthSpendBill | null>(null);

  function openForm(bill: MonthSpendBill | null) {
    setEditing(bill);
    setName(bill?.name ?? "");
    setAmount(bill ? String(bill.amount) : "");
    setCategoryId(bill?.categoryId ?? "");
    setCadence(bill?.cadence ?? "monthly");
    setNextDate(bill?.nextDate?.slice(0, 10) ?? "");
    setError(null);
    setOpen(true);
  }

  const onSave = async () => {
    const trimmed = name.trim();
    const amt = parseDollarInput(amount);
    if (!trimmed || !categoryId || !amt || !validBillDate(nextDate)) {
      setError("Enter a name, an amount, and a category.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const values = { name: trimmed, categoryId, amount: amt, cadence, nextDate: nextDate || null };
      if (editing) await patchFinanceBill(editing.id, values);
      else await createFinanceBill(values);
      setOpen(false);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t save bill.");
    } finally {
      setBusy(false);
    }
  };

  const onArchive = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await patchFinanceBill(id, { isActive: false });
      setOpen(false);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t archive bill.");
    } finally {
      setBusy(false);
    }
  };

  if (!bills) return <Text variant="secondary">Bills aren’t available right now.</Text>;
  const expected = summary.billsMonthlyBurn ?? 0;
  const paid = summary.billsMonthPaid ?? 0;

  return (
    <View className="gap-6">
      {bills.length ? (
        <FinanceCard>
          <FinanceHeadline label="Monthly bills" value={money(expected)}
            detail={`${money(paid)} paid in ${summary.label}`} />
          {expected > 0 ? <ProgressBar value={Math.min(1, paid / expected)} /> : null}
        </FinanceCard>
      ) : null}
      <FinanceSection title="Your bills">
        <FinanceCard flush>
          {bills.length === 0 ? (
            <FinanceEmpty title="No bills yet" detail="Add rent, subscriptions, and other recurring payments." />
          ) : bills.map((b, i) => {
            const archived = "isActive" in b && b.isActive === false;
            return (
              <FinanceRow key={b.id} divider={i > 0} title={b.name}
                subtitle={archived ? "Archived" : [b.categoryName, b.nextDate ? `Due ${financeDate(b.nextDate)}` : "No due date"].join(" · ")}
                value={money(b.amount)}
                valueDetail={b.monthPaid > 0 ? `${money(b.monthPaid)} paid` : cadenceLabel(b.cadence)}
                disabled={unavailable} onPress={archived ? undefined : () => openForm(b)} />
            );
          })}
          <FinanceAddRow label="Add bill" divider disabled={unavailable} onPress={() => openForm(null)} />
        </FinanceCard>
      </FinanceSection>

      <FinanceSheet open={open} onClose={() => { if (!busy) setOpen(false); }} title={editing ? "Edit bill" : "Add bill"}>
        {editing ? <Text variant="secondary">Past payments won’t change.</Text> : null}
        <TextField label="Name" accessibilityLabel="Bill name" size="compact" value={name} onChangeText={setName}
          placeholder="e.g. Rent" />
        <BillFields amount={amount} setAmount={setAmount} nextDate={nextDate} setNextDate={setNextDate}
          cadence={cadence} setCadence={setCadence} categoryId={categoryId} setCategoryId={setCategoryId}
          options={options} />
        {error ? <Text variant="secondary" tone="destructive">{error}</Text> : null}
        <Button label="Save bill" loading={busy} disabled={unavailable} onPress={() => void onSave()} />
        {editing ? (
          <Button label="Archive bill" variant="ghost" disabled={busy || unavailable}
            onPress={() => confirmAction("Archive bill?", editing.name, "Archive", () => void onArchive(editing.id))} />
        ) : null}
      </FinanceSheet>
    </View>
  );
}
