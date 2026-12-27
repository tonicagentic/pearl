import { useRef, useState } from "react";
import { View } from "react-native";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import {
  budgetForecastAmountLimit, budgetIncomeCharacters, type BudgetCashFlow as CashFlow, type BudgetForecastInput,
  type BudgetIncomeCharacter, type BudgetIncomeSource,
} from "@/lib/finance/budget-contract";
import { parseDollarInput, sumMoney } from "@/lib/finance/report-policy";
import { FinanceTargetPicker } from "./finance-target-picker";
import {
  FinanceButton as Button, AmountRow, Disclosure, FinanceAddRow, FinanceCard, FinanceHeadline, FinanceRow, FinanceSection,
  FinanceSheet, humanize, money,
} from "./finance-ui";

const sourceLabels: Record<BudgetIncomeCharacter, string> = {
  w2: "Wages", schedule_c: "Self-employment", interest: "Interest", support: "Non-taxable", other: "Other",
};
const filingLabels: Record<string, string> = {
  single: "Single", mfj: "Married filing jointly", mfs: "Married filing separately", hoh: "Head of household",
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

const characterOptions = budgetIncomeCharacters.map(id => ({ id, name: sourceLabels[id] }));

export function BudgetCashFlow({ flow, currentMonth, disabled, busy, onSave, onTaxSetup }: {
  flow: CashFlow;
  currentMonth: boolean;
  disabled: boolean;
  busy: boolean;
  onSave: (input: BudgetForecastInput & { revision: number }) => Promise<boolean>;
  onTaxSetup?: () => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [taxOpen, setTaxOpen] = useState(false);
  const nextKey = useRef(0);
  const { forecast, historical, expectedIncome, leftToSpend, tax } = flow;
  const revision = forecast?.revision ?? 0;
  const parsed = draft && parseDraft(draft);
  const changedRemotely = draft != null && draft.revision !== revision;
  const manual = forecast?.manualReserve != null;
  const shortfall = leftToSpend != null && leftToSpend < 0;
  const hasIncome = !!forecast?.sources.length;
  const begin = (reserve = false) => {
    const sources = forecast?.sources.map(source => sourceDraft(nextKey.current++, source)) ?? [];
    if (!reserve && !sources.length) sources.push(sourceDraft(nextKey.current++));
    setTaxOpen(reserve);
    setDraft({ sources, revision, manualReserve: amountText(forecast?.manualReserve ?? null) });
  };
  const editSource = (key: number, update: Partial<SourceDraft>) => {
    setDraft(current => current && ({ ...current, sources: current.sources.map(source => source.key === key ? { ...source, ...update } : source) }));
  };
  const field = (source: SourceDraft, index: number, key: AmountField, label: string) => (
    <TextField size="compact" label={label} accessibilityLabel={`Source ${index + 1} ${label.toLowerCase()}`}
      placeholder="0.00"
      keyboardType={key === "taxableMonthly" && source.taxCharacter === "schedule_c" ? "numbers-and-punctuation" : "decimal-pad"}
      value={source[key]} onChangeText={value => editSource(source.key, { [key]: value })} editable={!disabled} />
  );
  const minus = (n: number | null | undefined) => n == null ? "—" : money(n ? -n : 0);

  return (
    <View className="gap-6">
      {historical ? (
        <FinanceCard>
          <Text variant="secondary">This month is closed. Your spending and category targets are shown below.</Text>
        </FinanceCard>
      ) : (
        <FinanceCard>
          <FinanceHeadline label={currentMonth ? "Left to spend this month" : "Left to spend"}
            tone={shortfall ? "destructive" : "default"}
            value={leftToSpend == null ? "—" : shortfall ? `${money(-leftToSpend)} short` : money(leftToSpend)}
            detail={expectedIncome == null ? "Add your expected income to see what’s left." : null} />
          {expectedIncome == null ? (
            <Button label="Add expected income" size="inline" disabled={disabled} onPress={() => begin()} />
          ) : null}
          {expectedIncome != null && tax && tax.status !== "estimate" ? (
            <View className="gap-2">
              <Text variant="caption">
                {tax.status === "partial" ? `Partial tax estimate: ${money(tax.monthlyEstimate)}.` : "Tax estimate unavailable."}
                {tax.notes[0] ? ` ${tax.notes[0]}` : ""}
                {!manual ? " Set a tax reserve to see what’s left." : ""}
              </Text>
              {!manual && hasIncome ? (
                <Button label="Set tax reserve" size="sm" variant="secondary" disabled={disabled} onPress={() => begin(true)} />
              ) : null}
            </View>
          ) : null}
          {expectedIncome != null ? (
            <Disclosure label="Breakdown">
              <AmountRow label="Expected income" value={money(expectedIncome)} />
              <AmountRow label="Tax reserve" detail={manual ? "Set manually" : "Estimated"}
                value={tax?.applied == null ? "Not set" : minus(tax.applied)} />
              <AmountRow label="Unpaid bills" value={minus(flow.outstandingBills)} />
              <AmountRow label="Savings goals" value={minus(flow.remainingSavings)} />
              <AmountRow label="Already spent" value={minus(flow.postedOutflows)} />
              <AmountRow label="Left to spend" value={leftToSpend == null ? "Not available" : money(leftToSpend)} strong />
              {tax ? (
                <Disclosure label="Tax assumptions">
                  <Text variant="caption" weight="semibold">{[tax.year, tax.filingStatus && (filingLabels[tax.filingStatus] ?? humanize(tax.filingStatus)), tax.residentState, tax.residentLocality].filter(Boolean).join(" · ")}</Text>
                  {manual && tax.monthlyEstimate != null && tax.status === "estimate" ?
                    <Text variant="caption">Automatic estimate: {money(tax.monthlyEstimate)}.</Text> : null}
                  {tax.notes.map(note => <Text key={note} variant="caption">{note}</Text>)}
                  {onTaxSetup ? <Button label="Open tax setup" size="sm" variant="secondary" onPress={onTaxSetup} /> : null}
                </Disclosure>
              ) : null}
            </Disclosure>
          ) : null}
        </FinanceCard>
      )}

      {hasIncome || (historical && manual) ? (
        <FinanceSection title="Expected income" detail={expectedIncome == null ? undefined : money(expectedIncome)}
          action={historical ? undefined : { label: "Edit", accessibilityLabel: "Edit income", disabled, onPress: () => begin() }}>
          <FinanceCard flush>
            {forecast?.sources.map((source, index) => (
              <FinanceRow key={index} divider={index > 0} title={source.name} subtitle={sourceLabels[source.taxCharacter]}
                value={money(source.expectedMonthly)} />
            ))}
            {historical && manual ? (
              <FinanceRow divider={hasIncome} title="Tax reserve" subtitle="Set manually" value={money(forecast?.manualReserve)} />
            ) : null}
          </FinanceCard>
        </FinanceSection>
      ) : null}

      <FinanceSheet open={!!draft} onClose={() => { if (!busy) setDraft(null); }} title="Expected income">
        {draft ? <>
          <Text variant="secondary">Used for this month’s budget. Your transactions and tax records won’t change.</Text>
          {draft.sources.map((source, index) => (
            <FinanceCard key={source.key}>
              <View className="flex-row items-center justify-between gap-2">
                <Text variant="detail" weight="semibold">{source.name.trim() || `Income source ${index + 1}`}</Text>
                <Button label="Remove" accessibilityLabel={`Remove income source ${index + 1}`} size="sm" variant="ghost"
                  disabled={disabled} onPress={() => setDraft(current => current && ({ ...current, sources: current.sources.filter(item => item.key !== source.key) }))} />
              </View>
              <TextField size="compact" label="Name" accessibilityLabel={`Source ${index + 1} name`} maxLength={100}
                placeholder="e.g. Paycheck" value={source.name} onChangeText={name => editSource(source.key, { name })} editable={!disabled} />
              <FinanceTargetPicker label="Type" options={characterOptions} value={source.taxCharacter} allowEmpty={false}
                disabled={disabled} onChange={id => {
                  const character = id as BudgetIncomeCharacter;
                  if (source.taxCharacter !== character) {
                    editSource(source.key, { taxCharacter: character, taxableMonthly: "", federalWithholding: "", stateWithholding: "", localWithholding: "" });
                  }
                }} />
              {field(source, index, "expectedMonthly", source.taxCharacter === "w2" ? "Take-home cash" : "Expected cash")}
            </FinanceCard>
          ))}
          <FinanceCard flush>
            <FinanceAddRow label={draft.sources.length ? "Add another source" : "Add income source"}
              disabled={disabled || draft.sources.length >= 30}
              onPress={() => {
                const added = sourceDraft(nextKey.current++);
                setDraft(current => current && ({ ...current, sources: [...current.sources, added] }));
              }} />
          </FinanceCard>
          <Disclosure label="Tax details (optional)" open={taxOpen} onToggle={setTaxOpen}>
            <TextField size="compact" label="Manual tax reserve" accessibilityLabel="Manual tax reserve" keyboardType="decimal-pad"
              placeholder="Automatic"
              helperText="Amount to set aside for taxes this month. Leave blank to use the estimate."
              value={draft.manualReserve} editable={!disabled}
              onChangeText={manualReserve => setDraft(current => current && ({ ...current, manualReserve }))} />
            {draft.sources.map((source, index) => source.taxCharacter === "w2" || source.taxCharacter === "schedule_c" ? (
              <FinanceCard key={source.key}>
                <Text variant="detail" weight="semibold">{source.name.trim() || `Income source ${index + 1}`}</Text>
                {source.taxCharacter === "w2" ? (
                  <>
                    {field(source, index, "taxableMonthly", "Gross taxable wages")}
                    {field(source, index, "federalWithholding", "Federal withholding")}
                    {field(source, index, "stateWithholding", "State withholding")}
                    {tax?.residentLocality || source.localWithholding ? field(source, index, "localWithholding", "Local withholding") : null}
                    <Text variant="caption">Monthly income tax withheld. Enter 0 when none applies.</Text>
                  </>
                ) : (
                  <>
                    {field(source, index, "taxableMonthly", "Net profit after expenses")}
                    <Text variant="caption">Used only for taxes. Keep expected cash before expenses that already appear in your transactions.</Text>
                  </>
                )}
              </FinanceCard>
            ) : null)}
          </Disclosure>
          {changedRemotely ? <Text variant="caption" tone="destructive">Expected income changed elsewhere. Close and reopen to see the latest amounts.</Text> : null}
          {!parsed && draft.sources.some(source => source.name || source.expectedMonthly) ? (
            <Text variant="caption">
              {draft.sources.some(source => !source.name.trim() || !source.expectedMonthly.trim())
                ? "Name each source and enter its expected cash."
                : "Check the amounts. Take-home pay plus withholding can’t exceed gross wages."}
            </Text>
          ) : null}
          <Button label="Save income" loading={busy} disabled={disabled || !parsed || changedRemotely}
            onPress={() => {
              if (parsed && !changedRemotely) {
                void onSave({ ...parsed, revision: draft.revision }).then(saved => { if (saved) setDraft(null); });
              }
            }} />
        </> : null}
      </FinanceSheet>
    </View>
  );
}
