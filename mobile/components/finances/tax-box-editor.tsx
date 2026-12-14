import { useState } from "react";
import { TextInput, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import type { Fields, Line } from "@/src/finance-tax-documents";

const boxes = {
  w2_wages: "W-2 wages · 1",
  schedule_c: "1099-NEC · 1",
  interest: "Interest",
  tax_exempt: "Tax-exempt interest",
  ordinary_dividends: "Total dividends · 1a",
  qualified_dividend: "Qualified · 1b",
  capital_gain: "1099-B sale",
  federal: "Federal withheld",
  CA: "CA withheld",
  NY: "NY withheld",
  CO: "CO withheld",
  NYC: "NYC withheld",
} as const;
type Box = keyof typeof boxes;

export function dollars(value: number | null) {
  return value == null ? "missing" : `$${value.toFixed(2)}`;
}

function boxOf(line?: Line): Box | null {
  if (line?.target === "capital_gain") return "capital_gain";
  return line?.taxCharacter && Object.hasOwn(boxes, line.taxCharacter) ? line.taxCharacter : null;
}

export function BoxSummary({ line }: { line: Line }) {
  const box = boxOf(line);
  return (
    <View className="gap-1">
      <Text weight="medium">{line.label || line.sourceBox} · {line.status}</Text>
      <Text variant="secondary" tone="muted">
        {line.sourceBox ? `${line.sourceBox} · ` : ""}{box ? boxes[box] : "Choose a box"} · {line.date ? `${line.date} · ` : ""}
        {box === "capital_gain" ? `${line.term ?? "Term missing"} · proceeds ${dollars(line.proceeds)} · basis ${dollars(line.basis)}` : dollars(line.amount)}
        {box === "w2_wages" && ` · Box 3 ${dollars(line.ssWages)} · Box 5 ${dollars(line.medicareWages)}`}
      </Text>
    </View>
  );
}

export function TaxField({ label, value, change, numeric = false }: {
  label: string; value: string; change: (s: string) => void; numeric?: boolean;
}) {
  return (
    <View className="gap-1">
      <Text variant="secondary">{label}</Text>
      <TextInput accessibilityLabel={label} value={value} onChangeText={change} autoCorrect={false}
        keyboardType={numeric ? "decimal-pad" : "default"}
        className="min-h-11 rounded-xl border border-border px-3 text-foreground" />
    </View>
  );
}

function money(raw: string) {
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(raw.trim())) throw new Error("Enter each amount in USD, including any verified zeros.");
  return Number(raw);
}

export function TaxBoxEditor({ line, busy, save, cancel }: {
  line?: Line; busy: boolean; save: (fields: Fields) => void; cancel: () => void;
}) {
  const [box, setBox] = useState<Box | null>(boxOf(line));
  const [label, setLabel] = useState(line?.label ?? "");
  const [amount, setAmount] = useState(line?.amount?.toFixed(2) ?? "");
  const [ss, setSs] = useState(line?.ssWages?.toFixed(2) ?? "");
  const [medicare, setMedicare] = useState(line?.medicareWages?.toFixed(2) ?? "");
  const [proceeds, setProceeds] = useState(line?.proceeds?.toFixed(2) ?? "");
  const [basis, setBasis] = useState(line?.basis?.toFixed(2) ?? "");
  const [term, setTerm] = useState(line?.term ?? null);
  const [date, setDate] = useState(line?.date ?? "");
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
    <View className="gap-3">
      <Text weight="medium">{line ? "Check against the original" : "Add a box"}</Text>
      <View className="flex-row flex-wrap gap-2">
        {(Object.keys(boxes) as Box[]).map((key) => (
          <Button key={key} size="sm" label={boxes[key]} variant={box === key ? "primary" : "secondary"}
            accessibilityState={{ selected: box === key }} onPress={() => setBox(key)} />
        ))}
      </View>
      <TaxField label="Label (optional)" value={label} change={setLabel} />
      {sale ? (
        <>
          <Text variant="secondary" tone="muted">Use one total per term. Check adjustments with your accountant. Never assume zero basis.</Text>
          <TaxField label="Proceeds" value={proceeds} change={setProceeds} numeric />
          <TaxField label="Verified cost basis" value={basis} change={setBasis} numeric />
          <View className="flex-row gap-2">
            {(["short", "long"] as const).map((key) => (
              <Button key={key} size="sm" label={`${key} term`} variant={term === key ? "primary" : "secondary"} onPress={() => setTerm(key)} />
            ))}
          </View>
        </>
      ) : <TaxField label="Amount (USD)" value={amount} change={setAmount} numeric />}
      {box === "w2_wages" && (
        <>
          <TaxField label="Social Security wages · 3" value={ss} change={setSs} numeric />
          <TaxField label="Medicare wages · 5" value={medicare} change={setMedicare} numeric />
          <Text variant="secondary">Add federal, state and local income tax withheld as separate boxes. Exclude payroll taxes.</Text>
        </>
      )}
      {box === "schedule_c" && <Text variant="secondary">Enter gross receipts once. Review deductions under Schedule C after posting.</Text>}
      {(sale || date !== "") && <TaxField label="Date (YYYY-MM-DD, optional)" value={date} change={setDate} />}
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      <Button disabled={busy} label="Save and accept" onPress={accept} />
      <Button disabled={busy} label="Cancel" variant="ghost" onPress={cancel} />
    </View>
  );
}
