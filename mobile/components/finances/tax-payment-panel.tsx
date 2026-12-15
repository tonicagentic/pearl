import { useState } from "react";
import { Alert, View } from "react-native";
import { onlineManager, useMutation } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";
import { saveFinance } from "@/src/offline/finance";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { parseStatementCents } from "@/lib/finance/statement-types";
import { sumMoney } from "@/lib/finance/report-policy";
import { isPaymentDate, possiblePayments, type PaymentLedger } from "@/lib/finance/tax/payment-match";
import { authedJson } from "@/src/http";
import { useNetworkStatus } from "@/src/network-status";
import { usd } from "./finances-tax-summary-sections";

const path = "/api/v1/tax/events";

export function TaxPaymentPanel({ year, onChange }: { year: number; onChange: () => void }) {
  const { offline } = useNetworkStatus();
  const { ready, pending } = useFinanceState();
  const [jurisdiction, choose] = useState("");
  const [date, setDate] = useState("");
  const [amount, setAmount] = useState("");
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
      `${jurisdiction} · ${usd(amount)} · ${date}\nConfirm this is an estimated payment for tax year ${year}, not a return balance or withholding. ${matchId ? "No additional credit will be added. " : ""}No money will be sent.`,
      [{ text: "Cancel", style: "cancel" }, { text: verb, onPress: () => save.mutate({ date, amount, transactionId, matchId }) }]);
  };
  return (
    <View className="gap-4">
      <Text weight="semibold">{year} estimated payments</Text>
      {!!payments.length && <Text>Recorded total · {usd(sumMoney(payments.map(p => p.amount)))}</Text>}
      <Text variant="secondary" tone="muted">
        Only confirmed estimates count here. Withholding belongs in Inputs or reviewed forms.
      </Text>
      {offline && <Text variant="secondary">Manual records sync later. Reconnect to match bank payments.</Text>}
      {ledger.isFetching && <Text tone="muted">Checking payments…</Text>}
      {ledger.error && <Button label="Couldn’t load payments · Retry" variant="secondary" disabled={offline}
        onPress={() => void ledger.refetch()} />}
      {save.error && <Text tone="destructive" accessibilityRole="alert">{save.error.message}</Text>}
      {ledger.data && !payments.length && <Text tone="muted">No estimates recorded for {year}.</Text>}
      {payments.map(p => (
        <View key={p.id} className="gap-1 border-b border-border pb-2">
          <Text weight="medium">{p.jurisdiction} · {usd(p.amount)} · {p.date}</Text>
          {p.changed ? (
            <Text tone="destructive">Bank details changed. Check the posting date and amount, then remove and re-enter this payment to update your estimate.</Text>
          ) : (
            <Text variant="caption" tone="muted">{p.transactionId ? "Bank matched" : "Manual record"}</Text>
          )}
          <Button label="Remove record" size="sm" variant="ghost" disabled={disabled || (!!p.transactionId && (offline || pending))}
            onPress={() => Alert.alert(`Remove ${usd(p.amount)} from ${year}?`, "This removes the tax record only. The bank transaction won’t change.", [
              { text: "Cancel", style: "cancel" },
              { text: "Remove", style: "destructive", onPress: () => save.mutate({ id: p.id }) },
            ])} />
        </View>
      ))}
      <Text weight="medium">Where did you pay?</Text>
      <View className="flex-row flex-wrap gap-2">
        {["federal", "CA", "CO", "NY", "NYC"].map(code => (
          <Button key={code} label={code === "federal" ? "Federal" : code} size="sm"
            variant={jurisdiction === code ? "primary" : "secondary"} disabled={disabled}
            accessibilityState={{ selected: jurisdiction === code }} onPress={() => choose(code)} />
        ))}
      </View>
      <Text weight="medium">From your accounts</Text>
      <Text variant="caption" tone="muted">
        Posted USD tax debits, including January {year + 1}. Verify which year each payment covers.
      </Text>
      {ledger.data && !ledger.data.candidates.length && <Text tone="muted">No unlinked tax debits.</Text>}
      {ledger.data?.candidates.map(row => {
        const matches = possiblePayments(payments, row, jurisdiction).filter(p => !p.transactionId);
        return (
          <View key={row.id} className="gap-2 rounded-2xl border border-border p-3">
            <Text weight="medium">{usd(row.amount)} · {row.date}</Text>
            <Text variant="secondary" tone="muted">{row.account} · {row.memo}</Text>
            {matches.length ? matches.map(p => (
              <Button key={p.id} label={`Match existing ${p.jurisdiction} entry · ${p.date}`} variant="secondary"
                disabled={disabled || offline || pending} onPress={() => confirm(row.date, row.amount, row.id, p.id)} />
            )) : <Button label={jurisdiction ? `Record for ${year}` : "Choose jurisdiction above"} variant="secondary"
              disabled={disabled || offline || pending || !jurisdiction} onPress={() => confirm(row.date, row.amount, row.id)} />}
          </View>
        );
      })}
      <Text weight="medium">Enter a payment manually</Text>
      <TextField label="Date paid" placeholder="YYYY-MM-DD" value={date} editable={!disabled}
        onChangeText={setDate} helperText={`January ${year} through January ${year + 1}, not in the future.`} />
      <TextField label="Amount (USD)" keyboardType="decimal-pad" value={amount} editable={!disabled}
        onChangeText={setAmount} />
      <Button label={`Record for ${year}`} disabled={disabled || !jurisdiction || !valid}
        onPress={() => valid && confirm(date, cents / 100)} />
    </View>
  );
}
