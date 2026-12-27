import { useRef, useState } from "react";
import { Alert, View } from "react-native";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";

import { Badge } from "@/components/ui/badge";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { sumMoney } from "@/lib/finance/report-policy";
import {
  amount, fetchTaxInputs, incomeKinds, incomeType, itemization, saveTaxInputs, situations, totals,
  type Income, type InputChange, type Sale, type TaxInputs,
} from "@/src/finance-tax-inputs";
import { useNetworkStatus } from "@/src/network-status";
import { FinanceTargetPicker } from "./finance-target-picker";
import {
  FinanceButton as Button, AmountRow, ChoiceChips, FinanceAddRow, FinanceCard, FinanceDateField, FinanceEmpty, FinanceGroup,
  FinanceRow, FinanceSection, FinanceSheet, financeDate, humanize, money as dollars,
} from "./finance-ui";
import { jurisdictionLabel } from "./finances-tax-summary-sections";

const filingOptions = {
  single: "Single", mfj: "Married filing jointly", mfs: "Married filing separately", hoh: "Head of household",
};
const yesNo = { yes: "Yes", no: "No" };
const text = (value: number | null | undefined) => value == null ? "" : String(value);
const answer = (v: boolean | null) => v == null ? "unknown" : v ? "yes" : "no";
const keys = <T extends object>(obj: T) => Object.keys(obj) as (keyof T)[];
const otherKinds: Record<string, string> = { ltcg: "Long-term gain", stcg: "Short-term gain", k1_qbi: "K-1 qualified business income" };
const at = (obj: Record<string, string>, key: string) => obj[key] ?? otherKinds[key] ?? humanize(key);

type Editor = { type: "setup" | "file" } | { type: "income"; row?: Income }
  | { type: "sale"; row?: Sale } | { type: "expenses"; row: Income };
type Save = (build: () => InputChange, confirmation?: string, destructive?: boolean) => void;
type FormProps = { data: TaxInputs; save: Save };

function Choices({ label, options, value, change }: {
  label: string; options: Record<string, string>; value: string; change: (next: string) => void;
}) {
  const entries = Object.entries(options);
  if (entries.length > 3) {
    return <FinanceTargetPicker label={label} value={value} onChange={change} allowEmpty={false} emptyLabel="Choose one"
      options={entries.map(([id, name]) => ({ id, name }))} />;
  }
  return (
    <View className="gap-1.5">
      <Text variant="caption" weight="medium" className="px-0.5">{label}</Text>
      <ChoiceChips label={label} options={entries.map(([v, l]) => ({ value: v, label: l }))} value={value} onChange={change} />
    </View>
  );
}

function Field({ label, value, change, mode = "money", hint }: {
  label: string; value: string; change: (value: string) => void; mode?: "money" | "signed" | "text" | "state"; hint?: string;
}) {
  return (
    <TextField label={label} accessibilityLabel={label} size="compact" value={value} onChangeText={change} helperText={hint}
      placeholder={mode === "money" || mode === "signed" ? "0.00" : mode === "state" ? "CA" : undefined}
      keyboardType={mode === "money" ? "decimal-pad" : mode === "signed" ? "numbers-and-punctuation" : "default"}
      autoCorrect={false} autoCapitalize={mode === "state" ? "characters" : "sentences"}
      maxLength={mode === "state" ? 2 : 160} />
  );
}

function Setup({ data, save }: FormProps) {
  const { year, profile, withholding } = data;
  const [draft, set] = useState(profile);
  const [values, setValues] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(keys(totals).map((key) => [key, text(profile[key])])),
    priorYearAgi: text(profile.priorYearAgi),
    priorYearStateAgi: text(profile.priorYearStateAgi),
  }));
  const state = draft.residentState?.trim().toUpperCase() ?? "";
  const nyc = draft.residentLocality === "NYC";
  const visibleTotals = keys(totals).filter((k) => !k.includes("Local") || nyc || profile[k] !== 0 || values[k] !== "0");
  function build(): InputChange {
    if (!draft.filingStatus || state.length !== 2) throw new Error("Choose filing status and enter your state.");
    const amounts = Object.fromEntries(keys(totals).map((k) => [k, amount(values[k], totals[k])]));
    const agi = (key: string) => values[key].trim() ? amount(values[key], "AGI", true) : null;
    return { path: "year-setup", method: "PUT", values: {
      filingStatus: draft.filingStatus, residentState: state, residentLocality: draft.residentLocality,
      partYearResident: draft.partYearResident, hasDependents: draft.hasDependents,
      deductionMethod: draft.deductionMethod, ...Object.fromEntries(keys(situations).map((k) => [k, draft[k]])),
      ...amounts, ...(data.agiSupported ? { priorYearAgi: agi("priorYearAgi"), priorYearStateAgi: agi("priorYearStateAgi") } : {}),
    } };
  }
  const field = (key: string, label: string, signed = false) => (
    <Field key={key} label={label} mode={signed ? "signed" : "money"} value={values[key]}
      change={(value) => setValues({ ...values, [key]: value })} />
  );
  return (
    <>
      <Text variant="secondary">These answers apply only to {year}.</Text>
      <FinanceGroup title="Filing details" defaultOpen>
        <Choices label="Filing status" options={filingOptions} value={draft.filingStatus ?? ""}
          change={(filingStatus) => set({ ...draft, filingStatus })} />
        <Field label="Resident state" hint="Two-letter abbreviation" mode="state" value={draft.residentState ?? ""}
          change={(residentState) => set({ ...draft, residentState })} />
        {state && !["NY", "CO", "CA"].includes(state) ?
          <Text variant="caption">State estimates aren’t available for this state.</Text> : null}
        {state === "NY" || nyc ? <Choices label="New York City resident" options={yesNo} value={answer(nyc)}
          change={(v) => set({ ...draft, residentLocality: v === "yes" ? "NYC" : null })} /> : null}
        <Choices label="Part-year resident" options={yesNo} value={answer(draft.partYearResident)}
          change={(v) => set({ ...draft, partYearResident: v === "yes" })} />
        <Choices label="Dependents" options={yesNo} value={answer(draft.hasDependents)}
          change={(v) => set({ ...draft, hasDependents: v === "yes" })} />
        <Choices label="Deduction" options={{ standard: "Standard", itemize: "Itemized" }}
          value={draft.deductionMethod} change={(deductionMethod) => set({ ...draft, deductionMethod })} />
        {draft.deductionMethod === "itemize" ? <Text variant="caption">Itemized deductions aren’t included in estimates.</Text> : null}
      </FinanceGroup>
      <FinanceGroup title="Income sources" detail="What kinds of income you expect">
        {keys(situations).map((key) => <Choices key={key} label={situations[key]} options={{ ...yesNo, unknown: "Unsure" }}
          value={answer(draft[key])} change={(v) => set({ ...draft, [key]: v === "unknown" ? null : v === "yes" })} />)}
      </FinanceGroup>
      <FinanceGroup title={`${year - 1} return`} detail="Last year’s total tax">
        <Text variant="caption">Enter the total tax from last year’s return, before payments.</Text>
        {data.agiSupported ? <>
          {field("priorYearAgi", "Federal adjusted gross income (optional)", true)}
          {field("priorYearStateAgi", "State adjusted gross income (optional)", true)}
        </> : null}
        {visibleTotals.filter((k) => k.startsWith("prior")).map((k) => field(k, totals[k]))}
      </FinanceGroup>
      <FinanceGroup title={`${year} withholding`} detail="Income tax withheld so far">
        <Text variant="caption">Enter your total income tax withheld so far, including amounts from documents. Leave out estimated payments and payroll taxes.</Text>
        {Object.entries(withholding).map(([code, value]) =>
          <AmountRow key={code} label={`From documents · ${jurisdictionLabel(code)}`} value={dollars(value)} />)}
        {visibleTotals.filter((k) => k.startsWith("withholding")).map((k) => field(k, totals[k]))}
      </FinanceGroup>
      <Button label={`Save ${year} setup`} onPress={() => save(build,
        profile.residentState && profile.residentState !== state ? "Your state changed. Confirm all prior tax and withholding amounts match the new jurisdiction." : undefined)} />
    </>
  );
}

function IncomeForm({ data, row, save }: FormProps & { row?: Income }) {
  const [kind, setKind] = useState(row ? incomeType(row) : "");
  const [entityId, setEntity] = useState(row?.entityId ?? (data.entities.length === 1 ? data.entities[0].id : ""));
  const [label, setLabel] = useState(row?.label ?? "");
  const [value, setValue] = useState(text(row ? incomeType(row) === "schedule_c" ? row.grossReceipts : row.profit : null));
  const [ss, setSs] = useState(text(row?.ssWages));
  const [med, setMed] = useState(text(row?.medicareWages));
  const [qbi, setQbi] = useState(text(row?.qbiAmount));
  const business = kind === "schedule_c";
  const wages = kind === "w2_wages";
  const signed = ["rental", "k1_ordinary", "k1_qbi", "ltcg", "stcg"].includes(kind);
  const entities = data.entities.filter((e) => !wages || e.taxClass === "individual");
  const others = data.activities.filter((a) => a.id !== row?.id && a.entityId === entityId &&
    (incomeType(a) === kind || (kind.startsWith("k1") && a.formType === "k1")));
  const overlap = others.length > 0 || (["ltcg", "stcg"].includes(kind) && !!(data.sales.length || data.gains.length));
  function build(): InputChange {
    if (!kind || !label.trim() || !entities.some((e) => e.id === entityId)) {
      throw new Error("Choose an income type and entity, and name this source.");
    }
    return { path: "activity", method: "POST", values: {
      id: row?.id, entityId, label, taxCharacter: kind, confirmSeparateIncome: overlap,
      ...(business ? { grossReceipts: amount(value, "gross receipts") } : { profit: amount(value, "income", signed) }),
      ...(wages ? { ssWages: amount(ss, "box 3"), medicareWages: amount(med, "box 5") } : {}),
      ...(business || kind === "k1_ordinary" ? { qbiAmount: qbi.trim() ? amount(qbi, "QBI", true) : null } : {}),
    } };
  }
  return (
    <>
      <Choices label="Income type" options={incomeKinds} value={kind} change={(next) => {
        if (next !== kind) { setKind(next); setValue(""); setQbi(""); }
      }} />
      {entities.length ? <FinanceTargetPicker label="Earned by" options={entities} value={entityId} onChange={setEntity}
        allowEmpty={false} emptyLabel="Choose one" />
        : <Text variant="secondary">Add a personal entity in Settings first.</Text>}
      <Field label="Employer, business, or source" value={label} mode="text" change={setLabel} />
      <Field label={business ? "Gross receipts" : wages ? "Taxable wages (box 1)" : "Income amount"}
        value={value} mode={signed ? "signed" : "money"} change={setValue}
        hint={kind === "ordinary_dividends" ? "Box 1a minus box 1b. Enter qualified dividends separately."
          : business ? `Before expenses. Add expenses after saving. Current deductions: ${dollars(row?.expenses ?? 0)}.` : undefined} />
      {wages ? <FinanceGroup title="Other W-2 boxes" defaultOpen>
        <Field label="Social Security wages (box 3)" value={ss} change={setSs} />
        <Field label="Medicare wages (box 5)" value={med} change={setMed} />
        <Text variant="caption">Add withholding in your {data.year} setup.</Text>
      </FinanceGroup> : null}
      {business || kind === "k1_ordinary" ?
        <FinanceGroup title="Qualified business income" detail="Optional" defaultOpen={!!qbi}>
          <Field label="Qualified business income" hint="Used for the QBI deduction. It isn’t counted as extra income."
            value={qbi} mode="signed" change={setQbi} />
        </FinanceGroup> : null}
      {others.map((a) => <Text key={a.id} variant="secondary">Already recorded: {a.label} · {dollars(a.profit)}</Text>)}
      <Button label="Save income" onPress={() => save(build,
        overlap ? "Confirm this is separate income and isn’t already included in a document, estimate or sale." : undefined)} />
      {row ? <Button variant="ghost" label="Remove income" onPress={() => save(() => ({
        path: "activity", method: "DELETE", values: { id: row.id, entityId: row.entityId },
      }), `Remove ${row.label} from ${data.year}?`, true)} /> : null}
    </>
  );
}

function SaleForm({ data, row, save }: FormProps & { row?: Sale }) {
  const [description, setDescription] = useState(row?.description ?? "");
  const [date, setDate] = useState(row?.date?.slice(0, 10) ?? "");
  const [term, setTerm] = useState(row?.term ?? "");
  const [proceeds, setProceeds] = useState(text(row?.proceeds));
  const [basis, setBasis] = useState(text(row?.basis));
  const overlap = data.gains.some((s) => s.id !== row?.id) || data.sales.length > 0 ||
    data.activities.some((a) => ["ltcg", "stcg"].includes(a.taxCharacter));
  function build(): InputChange {
    if (!term || !description.trim()) throw new Error("Choose a term and enter a description.");
    return { path: "capital-gains", method: "POST", values: {
      id: row?.id, description, date: date.trim() || null, term, confirmSeparateIncome: overlap,
      proceeds: amount(proceeds, "proceeds"), basis: amount(basis, "cost basis"),
    } };
  }
  return (
    <>
      <Field label="Investment or brokerage" value={description} mode="text" change={setDescription} />
      <FinanceDateField label="Sale date (optional)" value={date} onChange={setDate} optional />
      <Choices label="Holding period" value={term} options={{ short: "Short term", long: "Long term" }} change={setTerm} />
      <Field label="Proceeds" value={proceeds} change={setProceeds} />
      <Field label="Cost basis" hint="Only enter 0 if you’ve confirmed it." value={basis} change={setBasis} />
      <Button label="Save sale" onPress={() => save(build,
        overlap ? "Confirm this sale isn’t included in another sale, event or brokerage summary." : undefined)} />
      {row ? <Button variant="ghost" label="Remove sale" onPress={() => save(() => ({
        path: "capital-gains", method: "DELETE", values: { id: row.id },
      }), `Remove ${row.description} from ${data.year}?`, true)} /> : null}
    </>
  );
}

function Expenses({ data, save, row }: FormProps & { row: Income }) {
  const [fields, set] = useState<Record<string, string>>(() => Object.fromEntries(
    data.expenses.filter((e) => e.activityId === row.id).map((e) => [e.category, text(e.amount)])));
  let preview;
  try { preview = itemization(fields, data.categories); } catch { /* Incomplete amount while typing. */ }
  return (
    <>
      <Text variant="secondary">Enter what {row.label} spent in each category. Meals are 50% deductible.</Text>
      {preview ? <FinanceCard className="gap-2">
        <AmountRow label="Gross receipts" value={dollars(row.grossReceipts)} />
        <AmountRow label="Deductions" value={dollars(preview.deductible)} />
        <AmountRow label="Net profit" value={dollars(sumMoney([row.grossReceipts ?? 0, -preview.deductible]))} strong />
      </FinanceCard> : null}
      {data.categories.map(({ id, label }) => (
        <Field key={id} label={label} value={fields[id] ?? ""} change={(v) => set({ ...fields, [id]: v })} />
      ))}
      <Button label="Save expenses" onPress={() => save(() => ({
        path: "business-expenses", method: "PUT", values: {
          activityId: row.id, entityId: row.entityId, amounts: itemization(fields, data.categories).amounts, replaceTotal: true,
        },
      }), row.expenses ? `Replace ${dollars(row.expenses)} of deductions with this itemization?` : undefined)} />
    </>
  );
}

function Filing({ data, save }: FormProps) {
  const [date, setDate] = useState(data.profile.returnFiledAt?.slice(0, 10) ?? "");
  return (
    <>
      <Text variant="secondary">Record a return you filed elsewhere. Pearl doesn’t file returns or make payments.</Text>
      <FinanceDateField label="Filing date" value={date} onChange={setDate} />
      <Button label="Save filing date" disabled={!date} onPress={() => save(() => ({
        path: "year-setup", method: "PATCH", values: { returnFiledAt: date.trim() },
      }), `Confirm you filed your ${data.year} return on ${financeDate(date, { year: true })}. This locks manual inputs until cleared.`)} />
      {data.profile.returnFiledAt ? <Button label="Clear filing date" variant="secondary" onPress={() => save(() => ({
        path: "year-setup", method: "PATCH", values: { returnFiledAt: null },
      }), "Clear this reminder to correct your inputs? This does not change an actual return.", true)} /> : null}
    </>
  );
}

type Props = { year: number; onChange: () => void };

export function TaxInputPanel(props: Props) {
  return <YearPanel key={props.year} {...props} />;
}

function YearPanel({ year, onChange }: Props) {
  const { offline } = useNetworkStatus();
  const { ready: downloaded, pending: syncing } = useFinanceState();
  const query = useQuery({
    queryKey: ["finances-tax-inputs", year], queryFn: () => fetchTaxInputs(year), staleTime: 0,
  });
  const [editor, setEditor] = useState<(Editor & { snapshot: TaxInputs }) | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const data = editor?.snapshot ?? query.data;
  if (!data) return (
    <View className="gap-2">
      <Text variant="secondary">{offline ? "Connect to review tax inputs." : query.isPending ? "Loading tax inputs…" : "Couldn’t load tax inputs."}</Text>
      {query.error ? <Button variant="secondary" label="Retry" onPress={() => void query.refetch()} /> : null}
    </View>
  );
  const { profile, activities } = data;
  const ready = Boolean(profile.filingStatus && profile.residentState);
  const filed = profile.returnFiledAt?.slice(0, 10);
  const stale = Boolean(query.error || (editor && editor.snapshot.revision !== query.data?.revision));
  const open = (next: Editor | null) => {
    setError("");
    setEditor(next ? { ...next, snapshot: data } : null);
  };
  const save: Save = (build, confirmation, destructive) => {
    if (pending.current || (offline && !downloaded) || stale) return;
    setError("");
    try {
      const change = build();
      if (change.method === "PATCH" && (offline || syncing)) throw new Error("Connect and finish syncing before changing filed status.");
      const apply = async () => {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        try {
          await saveTaxInputs(data, change);
          open(null);
          onChange();
          if (!offline) await query.refetch();
        } catch (err) {
          setError(err instanceof Error ? err.message : "Couldn’t save tax inputs.");
        } finally {
          setBusy(false);
          pending.current = false;
        }
      };
      if (confirmation) Alert.alert("Review change", confirmation, [
        { text: "Cancel", style: "cancel" },
        { text: "Confirm", style: destructive ? "destructive" : "default", onPress: () => void apply() },
      ]);
      else void apply();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Check these inputs.");
    }
  };
  const businesses = activities.filter((a) => incomeType(a) === "schedule_c");
  const reviewed = Boolean(profile.businessExpensesReviewedAt);
  const props = { data, save };
  const locked = busy || (offline && !downloaded) || stale;
  const title = !editor ? "" : editor.type === "setup" ? `${year} setup`
    : editor.type === "income" ? (editor.row ? "Edit income" : "Add income")
    : editor.type === "sale" ? (editor.row ? "Edit sale" : "Add investment sale")
    : editor.type === "expenses" ? "Business expenses" : `${year} return`;
  const hasSales = !!(data.gains.length || data.sales.length);
  const status = <>
    {error ? <Text variant="secondary" accessibilityRole="alert" tone="destructive">{error}</Text> : null}
    {stale || error ? <Button variant="secondary" disabled={busy || offline} label="Discard edits and refresh"
      onPress={() => { open(null); void query.refetch(); }} /> : null}
  </>;
  return (
    <View className="gap-6">
      {offline || stale ? <Text variant="secondary">{offline && downloaded ? "Changes sync when you’re back online." : "Refresh to see the latest inputs."}</Text> : null}
      <View pointerEvents={locked ? "none" : "auto"} className="gap-6" style={{ opacity: locked && !editor ? 0.5 : 1 }}>
        <FinanceCard flush>
          {ready ? (
            <FinanceRow title={`${year} setup`}
              subtitle={`${at(filingOptions, profile.filingStatus!)} · ${profile.residentState}${profile.residentLocality ? " · NYC" : ""}`}
              onPress={filed ? undefined : () => open({ type: "setup" })} />
          ) : (
            <FinanceEmpty title={`Set up ${year}`} detail="Confirm your filing status and where you live.">
              {!filed ? <Button size="sm" label="Get started" onPress={() => open({ type: "setup" })} /> : null}
            </FinanceEmpty>
          )}
        </FinanceCard>
        {ready ? <>
          <FinanceSection title="Income"
            detail={activities.length ? `${dollars(sumMoney(activities.map(item => item.profit)))} after expenses` : undefined}>
            <FinanceCard flush>
              {!activities.length && <FinanceEmpty title="No income yet" detail="Add a source or upload a tax document." />}
              {activities.map((row, i) => {
                const business = incomeType(row) === "schedule_c";
                const entity = data.entities.find((e) => e.id === row.entityId)?.name ?? "Unknown entity";
                return (
                  <View key={row.id}>
                    <FinanceRow divider={i > 0} title={row.label} value={dollars(row.profit)}
                      subtitle={`${at(incomeKinds, incomeType(row))} · ${entity}${row.posted ? " · Edit in Filing" : ""}`}
                      onPress={!filed && !row.posted ? () => open({ type: "income", row }) : undefined} />
                    {business ? (
                      <View className="flex-row flex-wrap items-center justify-between gap-2 px-4 pb-3">
                        <Text variant="caption" className="flex-1">
                          {row.grossReceipts == null ? "Add gross receipts to enter expenses."
                            : `${dollars(row.grossReceipts)} gross · ${dollars(row.expenses ?? 0)} expenses`}
                        </Text>
                        {!filed && row.grossReceipts != null ? <Button size="sm" variant="secondary" label="Expenses"
                          accessibilityLabel={`Expenses for ${row.label}`} onPress={() => open({ type: "expenses", row })} /> : null}
                      </View>
                    ) : null}
                  </View>
                );
              })}
              {!filed && <FinanceAddRow divider label="Add income" onPress={() => open({ type: "income" })} />}
            </FinanceCard>
          </FinanceSection>
          {hasSales || !filed ? (
            <FinanceSection title="Investment sales" detail={hasSales ? `${dollars(sumMoney([
              ...data.gains.map(item => item.proceeds - item.basis), ...data.sales.map(item => item.amount),
            ]))} net gain or loss` : undefined}>
              <FinanceCard flush>
                {data.gains.map((row, i) => (
                  <FinanceRow key={row.id} divider={i > 0} title={row.description} value={dollars(sumMoney([row.proceeds, -row.basis]))}
                    subtitle={`${humanize(row.term)}-term · ${dollars(row.basis)} basis${row.posted ? " · Edit in Filing" : ""}`}
                    onPress={!filed && !row.posted ? () => open({ type: "sale", row }) : undefined} />
                ))}
                {data.sales.map((sale, i) => (
                  <FinanceRow key={sale.id} divider={i > 0 || data.gains.length > 0} title={sale.term ? `${humanize(sale.term)}-term sale` : "Sale"}
                    subtitle={financeDate(sale.date, { year: true })} value={dollars(sale.amount)} />
                ))}
                {!filed && <FinanceAddRow divider={hasSales} label="Add sale" onPress={() => open({ type: "sale" })} />}
              </FinanceCard>
            </FinanceSection>
          ) : null}
          {businesses.length ? (
            <FinanceCard>
              <View className="flex-row items-center justify-between gap-3">
                <Text variant="detail" weight="semibold">Business expenses</Text>
                <Badge label={reviewed ? "Reviewed" : "Needs review"} tone={reviewed ? "success" : "warning"} />
              </View>
              {!filed ? <Button variant="secondary" label={reviewed ? "Undo review" : "Mark expenses reviewed"} onPress={() => save(() => ({
                path: "business-expenses/reviewed", method: "POST", values: { reviewed: !reviewed },
              }), reviewed ? undefined : `Have you checked deductions for all ${year} businesses, including any net-only amounts?`)} /> : null}
            </FinanceCard>
          ) : null}
        </> : null}
        {ready || filed ? (
          <FinanceCard flush>
            <FinanceRow title="Filing date" value={filed ? financeDate(filed, { year: true }) : "Not filed"} valueTone="muted"
              disabled={offline || syncing} onPress={() => open({ type: "file" })} />
          </FinanceCard>
        ) : null}
      </View>
      {busy && !editor ? <Text variant="secondary">Saving…</Text> : null}
      {editor ? null : status}
      <FinanceSheet open={!!editor} onClose={() => { if (!busy) open(null); }} title={title}>
        <View pointerEvents={locked ? "none" : "auto"} className="gap-4" style={{ opacity: locked ? 0.5 : 1 }}>
          {editor?.type === "setup" ? <Setup {...props} />
            : editor?.type === "income" ? <IncomeForm {...props} row={editor.row} />
            : editor?.type === "sale" ? <SaleForm {...props} row={editor.row} />
            : editor?.type === "expenses" ? <Expenses {...props} row={editor.row} />
            : editor?.type === "file" ? <Filing {...props} /> : null}
        </View>
        {busy ? <Text variant="secondary">Saving…</Text> : null}
        {status}
      </FinanceSheet>
    </View>
  );
}
