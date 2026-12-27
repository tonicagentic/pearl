import { useState } from "react";
import { Alert, View } from "react-native";
import { onlineManager, useMutation } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";
import { saveFinance } from "@/src/offline/finance";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { parseStatementCents } from "@/lib/finance/statement-types";
import { sumMoney } from "@/lib/finance/report-policy";
import { isPaymentDate, possiblePayments, type PaymentLedger } from "@/lib/finance/tax/payment-match";
import { authedJson } from "@/src/http";
import { useNetworkStatus } from "@/src/network-status";
import { RetryBanner } from "@/components/ui/retry-banner";
import {
  FinanceButton as Button, ChoiceChips, FinanceAddRow, FinanceCard, FinanceDateField, FinanceEmpty, FinanceHeadline, FinanceRow, FinanceSection,
  FinanceSheet, confirmAction, financeDate, money,
} from "./finance-ui";
import { jurisdictionLabel } from "./finances-tax-summary-sections";

const JURISDICTIONS = ["federal", "CA", "CO", "NY", "NYC"].map(value => ({ value, label: jurisdictionLabel(value) }));

const path = "/api/v1/tax/events";

export function TaxPaymentPanel({ year, onChange }: { year: number; onChange: () => void }) {
  const { offline } = useNetworkStatus();
  const { ready, pending } = useFinanceState();
  const [jurisdiction, choose] = useState("");
  const [date, setDate] = useState("");
  const [amount, setAmount] = useState("");
  const [adding, setAdding] = useState(false);
  const ledger = useQuery({
    queryKey: ["finances-tax-payments", year],
    queryFn: () => authedJson<PaymentLedger>(`${path}?year=${year}`),
    staleTime: 0,
  });
  const save = useMutation({
    networkMode: "always",
    mutationFn: async (change: { id: string } | {
      transactionId?: string; date: string; amount: number; matchId?: string;
    }) => {
      const bank = "id" in change ? ledger.data?.payments.find(p => p.id === change.id)?.transactionId : change.transactionId;
      if (ready && !bank) {
        if ("id" in change) saveFinance("payment.delete", { year, confirmed: true }, change.id);
        else saveFinance("payment.create", { year, confirmed: true, jurisdiction, date: change.date, amount: change.amount });
        return;
      }
      if (offline || pending || !onlineManager.isOnline()) throw new Error("Reconnect and sync before matching a bank payment.");
      await authedJson(path, {
        method: "id" in change ? "DELETE" : "POST",
        json: { ...change, year, confirmed: true, jurisdiction, type: "estimated_payment" },
      });
    },
    onSuccess: (_, change) => {
      if (!("id" in change) && !change.transactionId) {
        setDate("");
        setAmount("");
        setAdding(false);
      }
      onChange();
    },
    onError: () => void ledger.refetch(),
  });
  const disabled = (offline && !ready) || !ledger.data || ledger.isFetching || ledger.isError || save.isPending;
  const payments = ledger.data?.payments ?? [];
  const cents = parseStatementCents(amount);
  const valid = !!cents && cents > 0 && isPaymentDate(date, year);
  const confirm = (date: string, amount: number, transactionId?: string, matchId?: string) => {
    const verb = matchId ? "Match" : "Record";
    Alert.alert(`${verb} ${year} estimated payment?`,
      `${jurisdictionLabel(jurisdiction)} · ${money(amount)} · ${financeDate(date, { year: true })}\nConfirm this is an estimated payment for tax year ${year}, not a return balance or withholding. ${matchId ? "No additional credit will be added. " : ""}No money will be sent.`,
      [{ text: "Cancel", style: "cancel" }, { text: verb, onPress: () => save.mutate({ date, amount, transactionId, matchId }) }]);
  };
  const candidates = ledger.data?.candidates ?? [];
  const picker = (
    <View className="gap-1.5">
      <Text variant="caption" weight="medium" className="px-0.5">Paid to</Text>
      <ChoiceChips label="Paid to" options={JURISDICTIONS} value={jurisdiction} onChange={choose} disabled={disabled} />
    </View>
  );
  const error = save.error ? <Text variant="secondary" tone="destructive" accessibilityRole="alert">{save.error.message}</Text> : null;
  return (
    <View className="gap-6">
      {offline && <Text variant="secondary">Manual payments sync later. Reconnect to match bank payments.</Text>}
      {ledger.isFetching && !ledger.data && <Text variant="secondary">Checking payments…</Text>}
      {ledger.error && !offline ? <RetryBanner message="Couldn’t load payments." onPress={() => void ledger.refetch()} /> : null}
      {adding ? null : error}
      {ledger.data ? (
        <FinanceSection title="Estimated payments" detail="Record withholding in Inputs or your tax documents.">
          {payments.length ? (
            <FinanceCard>
              <FinanceHeadline label={`Paid for ${year}`} value={money(sumMoney(payments.map(p => p.amount)))} />
            </FinanceCard>
          ) : null}
          <FinanceCard flush>
            {!payments.length && <FinanceEmpty title="No payments yet" detail={`No estimates recorded for ${year}.`} />}
            {payments.map((p, i) => {
              const locked = disabled || (!!p.transactionId && (offline || pending));
              return (
                <View key={p.id}>
                  <FinanceRow divider={i > 0} title={jurisdictionLabel(p.jurisdiction)} value={money(p.amount)}
                    subtitle={`${financeDate(p.date, { year: true })} · ${p.transactionId ? "Matched to bank" : "Entered manually"}`}
                    chevron={false} disabled={locked} accessibilityHint="Remove this payment"
                    onPress={() => confirmAction(`Remove ${money(p.amount)} from ${year}?`,
                      "This removes the tax record only. The bank transaction won’t change.", "Remove",
                      () => save.mutate({ id: p.id }))} />
                  {p.changed ? (
                    <Text variant="caption" tone="destructive" className="px-4 pb-3">
                      The bank details changed. Remove this payment and record it again.
                    </Text>
                  ) : null}
                </View>
              );
            })}
            <FinanceAddRow divider label="Add payment" disabled={disabled} onPress={() => { save.reset(); setAdding(true); }} />
          </FinanceCard>
          {payments.length ? <Text variant="caption" className="px-1">Tap a payment to remove it.</Text> : null}
        </FinanceSection>
      ) : null}
      {candidates.length ? (
        <FinanceSection title="Found in your accounts" detail={`Includes payments through January ${year + 1}. Check which tax year each one covers.`}>
          <FinanceCard>
            {picker}
          </FinanceCard>
          {candidates.map(row => {
            const matches = possiblePayments(payments, row, jurisdiction).filter(p => !p.transactionId);
            return (
              <FinanceCard key={row.id}>
                <View className="flex-row items-start justify-between gap-3">
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text variant="detail" weight="medium">{row.memo || row.account}</Text>
                    <Text variant="caption">{financeDate(row.date, { year: true })} · {row.account}</Text>
                  </View>
                  <Text variant="detail" weight="semibold">{money(row.amount)}</Text>
                </View>
                {matches.length ? matches.map(p => (
                  <Button key={p.id} label={`Match to ${jurisdictionLabel(p.jurisdiction)} payment from ${financeDate(p.date)}`}
                    variant="secondary" disabled={disabled || offline || pending}
                    onPress={() => confirm(row.date, row.amount, row.id, p.id)} />
                )) : <Button label={jurisdiction ? `Record for ${year}` : "Choose who you paid"} variant="secondary"
                  disabled={disabled || offline || pending || !jurisdiction} onPress={() => confirm(row.date, row.amount, row.id)} />}
              </FinanceCard>
            );
          })}
        </FinanceSection>
      ) : null}
      <FinanceSheet open={adding} onClose={() => { if (!save.isPending) { setAdding(false); save.reset(); } }} title="Add payment">
        {picker}
        <TextField label="Amount" accessibilityLabel="Amount" size="compact" placeholder="0.00" keyboardType="decimal-pad"
          value={amount} editable={!disabled} onChangeText={setAmount} />
        <View className="gap-1.5">
          <FinanceDateField label="Date paid" value={date} onChange={setDate} disabled={disabled} />
          <Text variant="caption" tone={date && !isPaymentDate(date, year) ? "destructive" : "muted"} className="px-0.5">
            Between January {year} and January {year + 1}, and not in the future.
          </Text>
        </View>
        {error}
        <Button label={`Record for ${year}`} loading={save.isPending} disabled={disabled || !jurisdiction || !valid}
          onPress={() => valid && confirm(date, cents / 100)} />
      </FinanceSheet>
    </View>
  );
}
