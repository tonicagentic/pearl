import { useState } from "react";
import { View } from "react-native";
import { getDocumentAsync } from "expo-document-picker";
import { File, Paths } from "expo-file-system";

import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  parseStatementCents,
  type StatementAction,
  type StatementCsv,
  type StatementDetail,
  type StatementLine,
} from "@/lib/finance/statement-types";
import { previewCsv } from "@/src/finance-statements";
import { FinanceButton as Button, AmountRow, ChoiceChips, Disclosure, FinanceDateField, financeDate, money } from "./finance-ui";

function decimal(cents: number) {
  const n = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(n / 100)}.${String(n % 100).padStart(2, "0")}`;
}

export function statementMoney(cents: number, currency: string) {
  return money(cents / 100, { currency });
}

function Field({ label, value, onChange, disabled, integer }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  integer?: boolean;
}) {
  return (
    <TextField label={label} accessibilityLabel={label} size="compact" value={value} editable={!disabled}
      autoCorrect={false} keyboardType={integer ? "number-pad" : "numbers-and-punctuation"}
      placeholder={integer ? "0" : "0.00"} onChangeText={onChange} />
  );
}

export function StatementLines({ rows, liability, indices, currency = "USD" }: {
  rows: StatementLine[];
  liability: boolean;
  indices?: number[];
  currency?: string;
}) {
  const [limit, setLimit] = useState(20);
  return (
    <View className="gap-2">
      {rows.slice(0, limit).map((r, index) => (
        <AmountRow key={index} label={r.memo || "Untitled"}
          detail={`#${(indices?.[index] ?? index) + 1} · ${financeDate(r.date)}`}
          value={statementMoney(liability ? -r.cents : r.cents, currency)} />
      ))}
      {rows.length > limit && (
        <Button label="Show more lines" size="sm" variant="secondary" onPress={() => setLimit(limit + 50)} />
      )}
    </View>
  );
}

function dateValid(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}

export function StatementForm({ accountId, currency, liability, current, disabled, onSave }: {
  accountId: string;
  currency: string;
  liability: boolean;
  current?: StatementDetail;
  disabled: boolean;
  onSave: (action: StatementAction) => void;
}) {
  // Keep the original revision while typing; a background refresh must not let
  // this form overwrite changes made on another device.
  const [initial] = useState(current);
  const [start, setStart] = useState(initial?.start ?? "");
  const [end, setEnd] = useState(initial?.end ?? "");
  const [opening, setOpening] = useState(initial ? decimal(initial.openingCents) : "");
  const [ending, setEnding] = useState(initial ? decimal(initial.endingCents) : "");
  const [count, setCount] = useState(initial ? String(initial.lineCount) : "");
  const [positiveSpend, setPositiveSpend] = useState(liability);
  const [csv, setCsv] = useState<StatementCsv | null | undefined>();
  const [rows, setRows] = useState<StatementLine[] | null>(initial?.csv ?? null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const busy = disabled || reading;
  const validDates = dateValid(start) && dateValid(end) && start <= end;
  const reset = initial && (start !== initial.start || end !== initial.end ||
    liability !== initial.liability || currency !== initial.currency || csv !== undefined);

  async function chooseCsv() {
    setReading(true);
    setError("");
    try {
      const result = await getDocumentAsync({ type: ["text/csv", "text/plain"], copyToCacheDirectory: true });
      if (result.canceled) return;
      const file = new File(result.assets[0].uri);
      let text: string;
      try {
        if (file.size > 1_000_000) throw new Error("Choose a CSV under 1 MB.");
        text = await file.text();
      } finally {
        if (file.uri.startsWith(`${Paths.cache.uri.replace(/\/$/, "")}/`) && file.exists) file.delete();
      }
      const input = { text, positiveSpend };
      const preview = await previewCsv(accountId, start, end, input);
      setCsv(input);
      setRows(preview.rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read this CSV.");
    } finally {
      setReading(false);
    }
  }

  function save() {
    const openingCents = parseStatementCents(opening);
    const endingCents = parseStatementCents(ending);
    if (!validDates) return setError("Choose a start date and an end date on or after it.");
    if (openingCents === null || endingCents === null) return setError("Enter both balances, with up to two decimals.");
    if (!/^\d+$/.test(count) || Number(count) > 100_000) return setError("Enter the number of transactions on the statement.");
    setError("");
    const terms = { start, end, openingCents, endingCents, lineCount: Number(count) };
    onSave(initial
      ? { action: "edit", id: initial.id, revision: initial.revision, terms, csv }
      : { action: "create", terms, csv: csv ?? undefined });
  }

  return (
    <View className="gap-4">
      <Text variant="secondary">
        Copy these from your bank statement. Leave out pending transactions.
        {liability ? " Enter amounts owed as positive numbers and credit balances as negative." : ""}
      </Text>
      <FinanceDateField label="Start date" value={start} onChange={setStart} disabled={busy} />
      <FinanceDateField label="End date" value={end} onChange={setEnd} disabled={busy} />
      <Field label="Opening balance" value={opening} onChange={setOpening} disabled={busy} />
      <Field label="Ending balance" value={ending} onChange={setEnding} disabled={busy} />
      <Field integer label="Number of transactions" value={count} onChange={setCount} disabled={busy} />
      <Disclosure label="Compare with a CSV (optional)" defaultOpen={!!initial?.csv}>
        <Text variant="caption">
          Use a {currency} export with posted dates. This only compares lines and won’t import transactions.
        </Text>
        {!rows ? (
          <>
            <ChoiceChips value={positiveSpend ? "positive" : "negative"} disabled={busy}
              onChange={v => setPositiveSpend(v === "positive")}
              options={[{ value: "positive", label: "Spending is positive" }, { value: "negative", label: "Spending is negative" }]} />
            <Button label="Choose CSV" disabled={!validDates || busy} loading={reading} variant="secondary" onPress={chooseCsv} />
            {!validDates && <Text variant="caption">Choose the statement dates first.</Text>}
          </>
        ) : (
          <>
            <Text variant="secondary">{rows.length} CSV {rows.length === 1 ? "line" : "lines"}</Text>
            <StatementLines rows={rows} liability={liability} currency={currency} />
            <Button label="Remove CSV" variant="secondary" size="sm" disabled={busy} onPress={() => { setCsv(null); setRows(null); }} />
          </>
        )}
      </Disclosure>
      {reset && initial.matches.length > 0 && (
        <Text variant="secondary" tone="destructive">Saving these changes clears this draft’s matches.</Text>
      )}
      {error ? <Text variant="secondary" tone="destructive">{error}</Text> : null}
      <Button label="Save draft" disabled={busy} onPress={save} />
    </View>
  );
}
