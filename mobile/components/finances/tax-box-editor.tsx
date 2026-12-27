import { useState } from "react";
import { View } from "react-native";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import type { Fields, Line } from "@/src/finance-tax-documents";
import { FinanceTargetPicker } from "./finance-target-picker";
import { FinanceButton as Button, ChoiceChips, FinanceDateField, financeDate, humanize, money as formatMoney } from "./finance-ui";

const boxes = {
  w2_wages: "W-2 wages (box 1)",
  schedule_c: "1099-NEC (box 1)",
  interest: "Interest",
  tax_exempt: "Tax-exempt interest",
  ordinary_dividends: "Total dividends (box 1a)",
  qualified_dividend: "Qualified dividends (box 1b)",
  capital_gain: "1099-B sale",
  federal: "Federal withholding",
  CA: "CA withholding",
  NY: "NY withholding",
  CO: "CO withholding",
  NYC: "NYC withholding",
} as const;
type Box = keyof typeof boxes;

const statuses: Record<string, [string, BadgeTone]> = {
  pending: ["Needs review", "warning"],
  accepted: ["Accepted", "success"],
  rejected: ["Excluded", "muted"],
  committed: ["Added", "success"],
  ready: ["Draft", "warning"],
  failed: ["Couldn’t read", "destructive"],
};

export function TaxStatus({ status }: { status: string }) {
  const [label, tone] = statuses[status] ?? [humanize(status), "muted"];
  return <Badge label={label} tone={tone} className="self-center" />;
}

export function dollars(value: number | null) {
  return value == null ? "Missing" : formatMoney(value);
}

function boxOf(line?: Line): Box | null {
  if (line?.target === "capital_gain") return "capital_gain";
  return line?.taxCharacter && Object.hasOwn(boxes, line.taxCharacter) ? line.taxCharacter : null;
}

export function BoxSummary({ line }: { line: Line }) {
  const box = boxOf(line);
  const details = [
    line.sourceBox,
    box ? boxes[box] : "Choose a box",
    line.date ? financeDate(line.date, { year: true }) : null,
    box === "capital_gain"
      ? `${line.term ? `${humanize(line.term)} term` : "Holding period missing"} · Proceeds ${dollars(line.proceeds)} · Basis ${dollars(line.basis)}`
      : dollars(line.amount),
    box === "w2_wages" ? `Box 3 ${dollars(line.ssWages)} · Box 5 ${dollars(line.medicareWages)}` : null,
  ].filter(Boolean);
  return (
    <View className="gap-1">
      <View className="flex-row items-center justify-between gap-2">
        <Text variant="detail" weight="medium" className="flex-1">{line.label || line.sourceBox}</Text>
        <TaxStatus status={line.status} />
      </View>
      <Text variant="secondary">{details.join(" · ")}</Text>
    </View>
  );
}

export function TaxField({ label, value, change, numeric = false }: {
  label: string; value: string; change: (s: string) => void; numeric?: boolean;
}) {
  return (
    <TextField label={label} accessibilityLabel={label} size="compact" value={value} onChangeText={change}
      autoCorrect={false} placeholder={numeric ? "0.00" : undefined} keyboardType={numeric ? "decimal-pad" : "default"} />
  );
}

function money(raw: string) {
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(raw.trim())) throw new Error("Enter each amount in USD, including any verified zeros.");
  return Number(raw);
}

export function TaxBoxEditor({ line, busy, save }: {
  line?: Line; busy: boolean; save: (fields: Fields) => void;
}) {
  const [box, setBox] = useState<Box | null>(boxOf(line));
  const [label, setLabel] = useState(line?.label ?? "");
  const [amount, setAmount] = useState(line?.amount?.toFixed(2) ?? "");
  const [ss, setSs] = useState(line?.ssWages?.toFixed(2) ?? "");
  const [medicare, setMedicare] = useState(line?.medicareWages?.toFixed(2) ?? "");
  const [proceeds, setProceeds] = useState(line?.proceeds?.toFixed(2) ?? "");
  const [basis, setBasis] = useState(line?.basis?.toFixed(2) ?? "");
  const [term, setTerm] = useState(line?.term ?? null);
  const [date, setDate] = useState(line?.date?.slice(0, 10) ?? "");
  const [error, setError] = useState("");
  const sale = box === "capital_gain";
  function accept() {
    if (!box) return setError("Choose the box shown on the form.");
    if (sale && !term) return setError("Choose short or long term.");
    try {
      save({
        target: sale ? "capital_gain" : ["federal", "CA", "CO", "NY", "NYC"].includes(box) ? "withholding" : "activity",
        taxCharacter: box === "capital_gain" ? null : box,
        label: label.trim() || boxes[box], amount: sale ? null : money(amount),
        ssWages: box === "w2_wages" ? money(ss) : null,
        medicareWages: box === "w2_wages" ? money(medicare) : null,
        proceeds: sale ? money(proceeds) : null, basis: sale ? money(basis) : null,
        term: sale ? term : null, date: date.trim() || null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Check the amounts.");
    }
  }
  return (
    <>
      {line ? <Text variant="secondary">Check these values against the original form.</Text> : null}
      <FinanceTargetPicker label="Box" value={box ?? ""} onChange={(next) => setBox(next as Box)} allowEmpty={false}
        emptyLabel="Choose a box" options={(Object.keys(boxes) as Box[]).map((id) => ({ id, name: boxes[id] }))} />
      {sale ? (
        <>
          <Text variant="caption">Use one total for each holding period. Only enter a cost basis you’ve confirmed.</Text>
          <TaxField label="Proceeds" value={proceeds} change={setProceeds} numeric />
          <TaxField label="Verified cost basis" value={basis} change={setBasis} numeric />
          <View className="gap-1.5">
            <Text variant="caption" weight="medium" className="px-0.5">Holding period</Text>
            <ChoiceChips label="Holding period" value={term} onChange={setTerm}
              options={[{ value: "short" as const, label: "Short term" }, { value: "long" as const, label: "Long term" }]} />
          </View>
        </>
      ) : <TaxField label="Amount" value={amount} change={setAmount} numeric />}
      {box === "w2_wages" && (
        <>
          <TaxField label="Social Security wages (box 3)" value={ss} change={setSs} numeric />
          <TaxField label="Medicare wages (box 5)" value={medicare} change={setMedicare} numeric />
          <Text variant="caption">Add income tax withholding as separate boxes. Leave out payroll taxes.</Text>
        </>
      )}
      {box === "schedule_c" && <Text variant="caption">Enter gross receipts once. Add business expenses in Inputs after adding this form.</Text>}
      {(sale || date !== "") && <FinanceDateField label="Date (optional)" value={date} onChange={setDate} optional />}
      <TaxField label="Label (optional)" value={label} change={setLabel} />
      {error ? <Text variant="secondary" tone="destructive" accessibilityRole="alert">{error}</Text> : null}
      <Button disabled={busy} label="Save and accept" onPress={accept} />
    </>
  );
}
