import { useState } from "react";
import { TextInput, View } from "react-native";
import { getDocumentAsync } from "expo-document-picker";
import { File, Paths } from "expo-file-system";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import {
  parseStatementCents,
  type StatementAction,
  type StatementCsv,
  type StatementDetail,
  type StatementLine,
} from "@/lib/finance/statement-types";
import { previewCsv } from "@/src/finance-statements";

export function decimal(cents: number) {
  const n = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(n / 100)}.${String(n % 100).padStart(2, "0")}`;
}

function Field({ label, value, onChange, disabled }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  return (
    <View className="gap-1">
      <Text variant="secondary">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        editable={!disabled}
        autoCorrect={false}
        keyboardType="numbers-and-punctuation"
        onChangeText={onChange}
        className="min-h-11 rounded-xl border border-border px-3 text-foreground"
      />
    </View>
  );
}

export function StatementLines({ rows, liability, indices }: {
  rows: StatementLine[];
  liability: boolean;
  indices?: number[];
}) {
  const [limit, setLimit] = useState(20);
  return (
    <View className="gap-2">
      {rows.slice(0, limit).map((r, index) => (
        <Text key={index} variant="secondary">
          {(indices?.[index] ?? index) + 1}. {r.date} · {decimal(liability ? -r.cents : r.cents)} · {r.memo || "Untitled"}
        </Text>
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

export function StatementForm({ accountId, currency, liability, current, disabled, onSave, onCancel }: {
  accountId: string;
  currency: string;
  liability: boolean;
  current?: StatementDetail;
  disabled: boolean;
  onSave: (action: StatementAction) => void;
  onCancel: () => void;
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
    if (!validDates) return setError("Check both dates and their order (YYYY-MM-DD).");
    if (openingCents === null || endingCents === null) return setError("Enter both balances, with up to two decimals.");
    if (!/^\d+$/.test(count) || Number(count) > 100_000) return setError("Enter the number of posted statement lines.");
    setError("");
    const terms = { start, end, openingCents, endingCents, lineCount: Number(count) };
    onSave(initial
      ? { action: "edit", id: initial.id, revision: initial.revision, terms, csv }
      : { action: "create", terms, csv: csv ?? undefined });
  }

  return (
    <View className="gap-3">
      <Text variant="label" weight="medium">{initial ? "Edit statement" : "New statement"} · {currency}</Text>
      <Text variant="secondary" tone="muted">
        Enter both balances and count all posted lines on the statement, including payments, transfers and refunds. Exclude pending holds.
        {liability ? " Enter amounts owed as positive and credit balances as negative." : ""}
      </Text>
      <Field label="From (YYYY-MM-DD)" value={start} onChange={setStart} disabled={busy} />
      <Field label="Through (YYYY-MM-DD)" value={end} onChange={setEnd} disabled={busy} />
      <Field label="Opening balance" value={opening} onChange={setOpening} disabled={busy} />
      <Field label="Ending balance" value={ending} onChange={setEnding} disabled={busy} />
      <Field label="Posted line count" value={count} onChange={setCount} disabled={busy} />
      <View className="gap-2 rounded-2xl border border-border p-3">
        <Text weight="medium">Optional CSV comparison</Text>
        <Text variant="secondary" tone="muted">
          Choose a posted-date export in {currency}. Pearl previews it on the server and saves only the parsed lines with the draft. No transactions are imported.
        </Text>
        {!rows ? (
          <>
            <Button
              variant="quiet"
              label={positiveSpend ? "Amount: spending is positive" : "Amount: spending is negative"}
              disabled={busy}
              onPress={() => setPositiveSpend(!positiveSpend)}
            />
            <Text variant="caption">Tap to switch signs. Debit and credit columns use their own signs.</Text>
            <Button label="Preview CSV" disabled={!validDates || busy} loading={reading} variant="secondary" onPress={chooseCsv} />
            {!validDates && <Text variant="caption">Enter the period first.</Text>}
          </>
        ) : (
          <>
            <Text variant="secondary">{rows.length} CSV {rows.length === 1 ? "line" : "lines"} · {liability ? "change in amount owed" : "change in balance"}</Text>
            <StatementLines rows={rows} liability={liability} />
            <Button label="Remove CSV" variant="secondary" disabled={busy} onPress={() => { setCsv(null); setRows(null); }} />
          </>
        )}
      </View>
      {reset && initial.matches.length > 0 && (
        <Text tone="destructive">Saving these changes resets the draft’s matches. Closed snapshots are kept.</Text>
      )}
      {error ? <Text tone="destructive">{error}</Text> : null}
      <Button label="Save draft" disabled={busy} onPress={save} />
      <Button label="Cancel" variant="ghost" disabled={reading} onPress={onCancel} />
    </View>
  );
}
