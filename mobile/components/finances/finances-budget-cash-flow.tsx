import { useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  budgetForecastAmountLimit, budgetIncomeCharacters, type BudgetCashFlow, type BudgetForecastInput,
  type BudgetIncomeCharacter, type BudgetIncomeSource,
} from "@/lib/finance/budget-contract";
import { formatReportMoney as money, parseDollarInput, sumMoney } from "@/lib/finance/report-policy";

const sourceLabels: Record<BudgetIncomeCharacter, string> = {
  w2: "Wages", schedule_c: "Self-employment", interest: "Interest", support: "Non-taxable", other: "Other",
};
type AmountField = "expectedMonthly" | "taxableMonthly" | "federalWithholding" | "stateWithholding" | "localWithholding";
type SourceDraft = { key: number; name: string; taxCharacter: BudgetIncomeCharacter } & Record<AmountField, string>;
type Draft = { revision: number; sources: SourceDraft[]; manualReserve: string };
const amountText = (n: number | null) => n == null ? "" : String(n);

function sourceDraft(key: number, source?: BudgetIncomeSource): SourceDraft {
  return {
    key, name: source?.name ?? "", taxCharacter: source?.taxCharacter ?? "w2",
    expectedMonthly: amountText(source?.expectedMonthly ?? null), taxableMonthly: amountText(source?.taxableMonthly ?? null),
    federalWithholding: amountText(source?.federalWithholding ?? null),
    stateWithholding: amountText(source?.stateWithholding ?? null),
    localWithholding: amountText(source?.localWithholding ?? null),
  };
}

function parseDraft(draft: Draft): BudgetForecastInput | null {
  const parse = (input: string, signed = false) => {
    if (!input.trim()) return null;
    const text = input.trim();
    const negative = signed && text.startsWith("-");
    const amount = parseDollarInput(negative ? text.slice(1) : text);
    if (amount == null || amount >= budgetForecastAmountLimit) return NaN;
    return negative ? -amount : amount;
  };
  const manualReserve = parse(draft.manualReserve);
  if (Number.isNaN(manualReserve)) return null;
  const sources: BudgetIncomeSource[] = [];
  for (const source of draft.sources) {
    const { taxCharacter } = source;
    const wages = taxCharacter === "w2";
    const business = taxCharacter === "schedule_c";
    const name = source.name.trim();
    const expectedMonthly = parse(source.expectedMonthly);
    const taxableMonthly = wages || business ? parse(source.taxableMonthly, business) : null;
    const federalWithholding = wages ? parse(source.federalWithholding) : null;
    const stateWithholding = wages ? parse(source.stateWithholding) : null;
    const localWithholding = wages ? parse(source.localWithholding) : null;
    if (!name || expectedMonthly == null || [expectedMonthly, taxableMonthly, federalWithholding, stateWithholding, localWithholding].some(Number.isNaN)) return null;
    if (wages && taxableMonthly != null &&
        sumMoney([expectedMonthly, federalWithholding ?? 0, stateWithholding ?? 0, localWithholding ?? 0]) > taxableMonthly) return null;
    sources.push({ name, taxCharacter, expectedMonthly, taxableMonthly, federalWithholding, stateWithholding, localWithholding });
  }
  return { sources, manualReserve };
}

export function ExpectedIncomeCard({ flow, disabled, busy, onSave }: {
  flow: BudgetCashFlow;
  disabled: boolean;
  busy: boolean;
  onSave: (input: BudgetForecastInput & { revision: number }) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const nextKey = useRef(0);
  const { forecast, historical, expectedIncome } = flow;
  const revision = forecast?.revision ?? 0;
  const parsed = draft && parseDraft(draft);
  const changedRemotely = draft != null && draft.revision !== revision;
  const begin = (addSource: boolean) => {
    const sources = forecast?.sources.map(source => sourceDraft(nextKey.current++, source)) ?? [];
    if (addSource && !sources.length) sources.push(sourceDraft(nextKey.current++));
    setDraft({ sources, revision, manualReserve: amountText(forecast?.manualReserve ?? null) });
  };
  const editSource = (key: number, update: Partial<SourceDraft>) => {
    setDraft(current => current && ({ ...current, sources: current.sources.map(source => source.key === key ? { ...source, ...update } : source) }));
  };

  const field = (source: SourceDraft, index: number, key: AmountField, label: string) => (
    <TextField size="compact" label={label} accessibilityLabel={`Source ${index + 1} ${label.toLowerCase()}`}
      keyboardType={key === "taxableMonthly" && source.taxCharacter === "schedule_c" ? "default" : "decimal-pad"}
      value={source[key]} onChangeText={value => editSource(source.key, { [key]: value })} editable={!disabled} />
  );

  return (
    <View className="gap-3 rounded-2xl border border-border p-4">
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1 gap-1">
          <Text variant="label" weight="semibold">Expected income</Text>
          <Text variant="title">{expectedIncome == null ? "Not set" : money(expectedIncome)}</Text>
        </View>
        {!historical && !draft ? <Button label={forecast?.sources.length ? "Edit income" : "Add income"} size="sm"
          variant="secondary" disabled={disabled} onPress={() => begin(true)} /> : null}
      </View>
      {draft ? (
        <View className="gap-4">
          <Text variant="caption" tone="muted">These amounts are for this month’s forecast only. They don’t create bank transactions or change your tax records.</Text>
          <TextField size="compact" label="Manual tax reserve" accessibilityLabel="Manual tax reserve" keyboardType="decimal-pad"
            helperText="Additional amount to set aside this month. Leave blank for the estimate, or enter 0 for no reserve."
            value={draft.manualReserve} editable={!disabled}
            onChangeText={manualReserve => setDraft(current => current && ({ ...current, manualReserve }))} />
          {draft.sources.map((source, index) => (
            <View key={source.key} className="gap-2 border-t border-border pt-3">
              <View className="flex-row items-center justify-between gap-2">
                <Text variant="label" weight="semibold">Income source {index + 1}</Text>
                <Button label="Remove" accessibilityLabel={`Remove income source ${index + 1}`} size="sm" variant="ghost"
                  disabled={disabled} onPress={() => setDraft(current => current && ({ ...current, sources: current.sources.filter(item => item.key !== source.key) }))} />
              </View>
              <TextField size="compact" label="Name" accessibilityLabel={`Source ${index + 1} name`} maxLength={100}
                value={source.name} onChangeText={name => editSource(source.key, { name })} editable={!disabled} />
              <View className="flex-row flex-wrap gap-2">
                {budgetIncomeCharacters.map(character => (
                  <Pressable key={character} accessibilityRole="radio" accessibilityLabel={`Source ${index + 1} ${sourceLabels[character]}`}
                    accessibilityState={{ checked: source.taxCharacter === character }} disabled={disabled}
                    className={`min-h-11 justify-center rounded-full border border-border px-3 ${source.taxCharacter === character ? "bg-muted" : ""}`}
                    onPress={() => {
                      if (source.taxCharacter !== character) {
                        editSource(source.key, { taxCharacter: character, taxableMonthly: "", federalWithholding: "", stateWithholding: "", localWithholding: "" });
                      }
                    }}>
                    <Text variant="caption" weight={source.taxCharacter === character ? "semibold" : "regular"}>{sourceLabels[character]}</Text>
                  </Pressable>
                ))}
              </View>
              {field(source, index, "expectedMonthly", source.taxCharacter === "w2" ? "Take-home cash" : "Expected cash")}
              {source.taxCharacter === "w2" ? (
                <>
                  {field(source, index, "taxableMonthly", "Gross taxable wages")}
                  {field(source, index, "federalWithholding", "Federal withholding")}
                  {field(source, index, "stateWithholding", "State withholding")}
                  {flow.tax?.residentLocality || source.localWithholding ? field(source, index, "localWithholding", "Local withholding") : null}
                  <Text variant="caption" tone="muted">Use monthly income-tax withholding, not payroll deductions. Enter 0 when none applies.</Text>
                </>
              ) : null}
              {source.taxCharacter === "schedule_c" ? (
                <>
                  {field(source, index, "taxableMonthly", "Net profit after expenses")}
                  <Text variant="caption" tone="muted">Net profit is for tax only. Don’t deduct expenses from expected cash if they already appear in posted outflows.</Text>
                </>
              ) : null}
            </View>
          ))}
          <Button label="Add another source" variant="secondary" size="sm" disabled={disabled || draft.sources.length >= 30}
            onPress={() => {
              const added = sourceDraft(nextKey.current++);
              setDraft(current => current && ({ ...current, sources: [...current.sources, added] }));
            }} />
          {changedRemotely ? <Text variant="caption" tone="destructive">Expected income changed. Cancel and reopen to review the latest amounts.</Text> : null}
          {!parsed ? <Text variant="caption" tone="muted">Name each source and enter its expected cash. Use dollars and cents; take-home plus entered withholding can’t exceed gross wages.</Text> : null}
          <View className="flex-row gap-2">
            <Button label="Save forecast" size="sm" loading={busy} disabled={disabled || !parsed || changedRemotely}
              onPress={() => {
                if (parsed && !changedRemotely) {
                  void onSave({ ...parsed, revision: draft.revision }).then(saved => { if (saved) setDraft(null); });
                }
              }} />
            <Button label="Cancel" size="sm" variant="ghost" disabled={busy} onPress={() => setDraft(null)} />
          </View>
        </View>
      ) : (
        <>
          {forecast?.sources.map((source, index) => (
            <AmountRow key={index} label={`${source.name} · ${sourceLabels[source.taxCharacter]}`} value={money(source.expectedMonthly)} />
          ))}
          {historical && forecast?.manualReserve != null ?
            <AmountRow label="Saved manual tax reserve" value={money(forecast.manualReserve)} /> : null}
          {!historical && flow.tax?.applied == null && !disabled && forecast?.sources.length ?
            <Button label="Enter manual reserve" size="sm" variant="secondary" onPress={() => begin(false)} /> : null}
        </>
      )}
    </View>
  );
}

function AmountRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-baseline justify-between gap-2">
      <Text variant="secondary" tone="muted" className="flex-1">{label}</Text>
      <Text variant="secondary" weight="medium">{value}</Text>
    </View>
  );
}

export function LeftToSpendCard({ flow, currentMonth, onTaxSetup }: {
  flow: BudgetCashFlow;
  currentMonth: boolean;
  onTaxSetup?: () => void;
}) {
  const [showNotes, setShowNotes] = useState(false);
  const { historical, leftToSpend, tax } = flow;
  const manual = flow.forecast?.manualReserve != null;
  const shortfall = leftToSpend != null && leftToSpend < 0;
  const taxLabel = manual ? "Additional tax reserve · Manual" : "Additional tax reserve";
  return (
    <View className="gap-2 rounded-2xl border border-border p-4">
      <Text variant="label" weight="semibold">{currentMonth ? "Left to spend this month" : "Left to spend"}</Text>
      {historical ? <Text variant="secondary" tone="muted">This month is closed. Posted spending and category targets are shown below.</Text> : (
        <>
          <Text variant="title" className={shortfall ? "text-destructive" : ""}>
            {leftToSpend == null ? "Not available" : shortfall ? `${money(-leftToSpend)} shortfall` : money(leftToSpend)}
          </Text>
          {flow.expectedIncome == null ? <Text variant="caption" tone="muted">Add expected income to calculate what’s left.</Text> : null}
          <AmountRow label={taxLabel} value={tax?.applied == null ? "Not set" : money(tax.applied)} />
          {tax && tax.status !== "estimate" ? (
            <Text variant="caption" tone="muted">
              {tax.status === "partial" ? `Partial tax estimate: ${money(tax.monthlyEstimate ?? NaN)} for modeled taxes.` : "Tax estimate unavailable."}
              {" "}{tax.notes[0]}{!manual && flow.expectedIncome != null ? " Enter a manual reserve to calculate what’s left." : ""}
            </Text>
          ) : null}
          <AmountRow label="Unpaid confirmed bills" value={money(flow.outstandingBills ?? NaN)} />
          <AmountRow label="Remaining savings set-asides" value={money(flow.remainingSavings ?? NaN)} />
          <AmountRow label="Posted outflows" value={money(flow.postedOutflows ?? NaN)} />
          {tax ? (
            <>
              <Button label={showNotes ? "Hide tax assumptions" : "Show tax assumptions"} size="sm" variant="ghost"
                accessibilityState={{ expanded: showNotes }} onPress={() => setShowNotes(!showNotes)} />
              {showNotes ? (
                <View className="gap-1">
                  <Text variant="caption" weight="semibold">{[tax.year, tax.filingStatus?.toUpperCase(), tax.residentState, tax.residentLocality].filter(Boolean).join(" · ")}</Text>
                  {manual && tax.monthlyEstimate != null && tax.status === "estimate" ?
                    <Text variant="caption" tone="muted">Automatic estimate: {money(tax.monthlyEstimate)}.</Text> : null}
                  {tax.notes.map(note => <Text key={note} variant="caption" tone="muted">{note}</Text>)}
                  {onTaxSetup ? <Button label="Open tax setup" size="sm" variant="secondary" onPress={onTaxSetup} /> : null}
                </View>
              ) : null}
            </>
          ) : null}
        </>
      )}
    </View>
  );
}
