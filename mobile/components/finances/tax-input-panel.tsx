import { useRef, useState } from "react";
import { Alert, View } from "react-native";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { TextField } from "@/components/ui/text-field";
import { sumMoney } from "@/lib/finance/report-policy";
import {
  amount, fetchTaxInputs, incomeKinds, incomeType, itemization, saveTaxInputs, situations, totals,
  type Income, type InputChange, type Sale, type TaxInputs,
} from "@/src/finance-tax-inputs";
import { useNetworkStatus } from "@/src/network-status";

const filingOptions = {
  single: "Single", mfj: "Married jointly", mfs: "Married separately", hoh: "Head of household",
};
const yesNo = { yes: "Yes", no: "No" };
const dollars = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const text = (value: number | null | undefined) => value == null ? "" : String(value);
const answer = (v: boolean | null) => v == null ? "unknown" : v ? "yes" : "no";
const keys = <T extends object>(obj: T) => Object.keys(obj) as (keyof T)[];
const at = (obj: Record<string, string>, key: string) => obj[key] ?? key;

type Editor = { type: "setup" | "file" } | { type: "income"; row?: Income }
  | { type: "sale"; row?: Sale } | { type: "expenses"; row: Income };
type Save = (build: () => InputChange, confirmation?: string, destructive?: boolean) => void;
type FormProps = { data: TaxInputs; save: Save };

function Choices({ label, options, value, change }: {
  label: string; options: Record<string, string>; value: string; change: (next: string) => void;
}) {
  return (
    <View className="gap-1.5">
      <Text variant="secondary">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {Object.entries(options).map(([key, title]) => (
          <Button key={key} label={title} accessibilityLabel={`${label}: ${title}${key === value ? ", selected" : ""}`}
            variant={key === value ? "primary" : "secondary"} size="sm" onPress={() => change(key)} />
        ))}
      </View>
    </View>
  );
}

function Field({ label, value, change, mode = "money" }: {
  label: string; value: string; change: (value: string) => void; mode?: "money" | "signed" | "text" | "state";
}) {
  return (
    <TextField label={label} accessibilityLabel={label} value={value} onChangeText={change}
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
      <Text weight="semibold">{year} setup</Text>
      <Text variant="secondary">These answers apply only to {year}. Edit your name and address in Settings.</Text>
      <Choices label="Filing status" options={filingOptions} value={draft.filingStatus ?? ""}
        change={(filingStatus) => set({ ...draft, filingStatus })} />
      <Field label="Resident state · 2 letters" mode="state" value={draft.residentState ?? ""}
        change={(residentState) => set({ ...draft, residentState })} />
      {state && !["NY", "CO", "CA"].includes(state) ?
        <Text variant="secondary">State estimates aren’t available for this state.</Text> : null}
      {state === "NY" || nyc ? <Choices label="New York City resident" options={yesNo} value={answer(nyc)}
        change={(v) => set({ ...draft, residentLocality: v === "yes" ? "NYC" : null })} /> : null}
      <Choices label="Part-year resident" options={yesNo} value={answer(draft.partYearResident)}
        change={(v) => set({ ...draft, partYearResident: v === "yes" })} />
      <Choices label="Dependents" options={yesNo} value={answer(draft.hasDependents)}
        change={(v) => set({ ...draft, hasDependents: v === "yes" })} />
      <Choices label="Personal deduction" options={{ standard: "Standard", itemize: "Itemize" }}
        value={draft.deductionMethod} change={(deductionMethod) => set({ ...draft, deductionMethod })} />
      {draft.deductionMethod === "itemize" ? <Text variant="secondary">Schedule A isn’t modeled in estimates.</Text> : null}
      <Text weight="medium">Expected sources</Text>
      {keys(situations).map((key) => <Choices key={key} label={situations[key]} options={{ ...yesNo, unknown: "Unsure" }}
        value={answer(draft[key])} change={(v) => set({ ...draft, [key]: v === "unknown" ? null : v === "yes" })} />)}
      <Text weight="medium">{year - 1} return · tax, not balance due</Text>
      {data.agiSupported ? <>
        {field("priorYearAgi", "Federal adjusted gross income · optional", true)}
        {field("priorYearStateAgi", "State adjusted gross income · optional", true)}
      </> : null}
      {visibleTotals.filter((k) => k.startsWith("prior")).map((k) => field(k, totals[k]))}
      <Text weight="medium">{year} withholding to date</Text>
      <Text variant="secondary">Enter totals including documents once. Exclude estimated payments and payroll taxes.</Text>
      {Object.entries(withholding).map(([code, value]) =>
        <Text key={code} variant="secondary">Already posted · {code}: {dollars(value)}</Text>)}
      {visibleTotals.filter((k) => k.startsWith("withholding")).map((k) => field(k, totals[k]))}
      <Button label={`Save ${year} setup`} onPress={() => save(build,
        profile.residentState && profile.residentState !== state ? "Your state changed. Confirm all prior tax and withholding amounts match the new jurisdiction." : undefined)} />
    </>
  );
}

function IncomeForm({ data, row, save }: FormProps & { row?: Income }) {
  const [kind, setKind] = useState(row ? incomeType(row) : "");
  const [entityId, setEntity] = useState(row?.entityId ?? "");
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
      <Text weight="semibold">{row ? "Correct" : "Add"} {data.year} income</Text>
      <Choices label="Income type" options={incomeKinds} value={kind} change={(next) => {
        if (next !== kind) { setKind(next); setValue(""); setQbi(""); }
      }} />
      {entities.length ? <Choices label="Filing entity" options={Object.fromEntries(entities.map((e) => [e.id, e.name]))}
        value={entityId} change={setEntity} /> : <Text variant="secondary">Add a personal entity in Settings first.</Text>}
      <Field label="Employer, business or source" value={label} mode="text" change={setLabel} />
      {kind === "ordinary_dividends" ? <Text variant="secondary">Enter box 1a minus box 1b. Enter qualified dividends separately.</Text> : null}
      {business ? <Text variant="secondary">Enter gross before expenses. Itemize expenses after saving. Current deductions: {dollars(row?.expenses ?? 0)}.</Text> : null}
      <Field label={business ? "Gross receipts" : wages ? "Box 1 · taxable wages" : "Income amount"}
        value={value} mode={signed ? "signed" : "money"} change={setValue} />
      {wages ? <>
        <Field label="Box 3 · Social Security wages" value={ss} change={setSs} />
        <Field label="Box 5 · Medicare wages" value={med} change={setMed} />
        <Text variant="secondary">Include withholding once in year setup.</Text>
      </> : null}
      {business || kind === "k1_ordinary" ?
        <Field label="Qualified business income · optional, not added again" value={qbi} mode="signed" change={setQbi} /> : null}
      {others.map((a) => <Text key={a.id} variant="secondary">Already recorded: {a.label} · {dollars(a.profit)}</Text>)}
      <Button label="Save income" onPress={() => save(build,
        overlap ? "Confirm this is separate income and isn’t already included in a document, estimate or sale." : undefined)} />
      {row ? <Button variant="ghost" label="Remove manual income" onPress={() => save(() => ({
        path: "activity", method: "DELETE", values: { id: row.id, entityId: row.entityId },
      }), `Remove ${row.label} from ${data.year}?`, true)} /> : null}
    </>
  );
}

function SaleForm({ data, row, save }: FormProps & { row?: Sale }) {
  const [description, setDescription] = useState(row?.description ?? "");
  const [date, setDate] = useState(row?.date ?? "");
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
      <Text weight="semibold">{data.year} personal return · security sale</Text>
      <Field label="Investment or brokerage summary" value={description} mode="text" change={setDescription} />
      <Field label="Sale date · YYYY-MM-DD (omit for summary)" mode="text" value={date} change={setDate} />
      <Choices label="Holding term" value={term} options={{ short: "Short", long: "Long" }} change={setTerm} />
      <Field label="Proceeds" value={proceeds} change={setProceeds} />
      <Field label="Cost basis · enter zero only if verified" value={basis} change={setBasis} />
      <Button label="Save sale" onPress={() => save(build,
        overlap ? "Confirm this sale isn’t included in another sale, event or brokerage summary." : undefined)} />
      {row ? <Button variant="ghost" label="Remove manual sale" onPress={() => save(() => ({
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
      <Text weight="semibold">{row.label} · {data.year} Schedule C</Text>
      <Text variant="secondary">Enter full spending by category. Meals count at 50%. Blank lines count as zero.</Text>
      {data.categories.map(({ id, label }) => (
        <Field key={id} label={label} value={fields[id] ?? ""} change={(v) => set({ ...fields, [id]: v })} />
      ))}
      {preview ? <Text>{dollars(row.grossReceipts!)} gross − {dollars(preview.deductible)} deductions = {dollars(row.grossReceipts! - preview.deductible)} net</Text> : null}
      <Button label="Save itemized expenses" onPress={() => save(() => ({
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
      <Text weight="semibold">{data.year} return</Text>
      <Text variant="secondary">Record a return already filed elsewhere. Pearl doesn’t file or make payments.</Text>
      <Field label="Actual filing date · YYYY-MM-DD" value={date} mode="text" change={setDate} />
      <Button label="Record filed date" onPress={() => save(() => ({
        path: "year-setup", method: "PATCH", values: { returnFiledAt: date.trim() },
      }), `Confirm you filed your ${data.year} return on ${date}. This locks manual inputs until cleared.`)} />
      {data.profile.returnFiledAt ? <Button label="Clear filed status" variant="secondary" onPress={() => save(() => ({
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
  return (
    <View className="gap-3 rounded-2xl border border-border p-4">
      <Text variant="label" weight="semibold">{year} tax inputs</Text>
      {offline || stale ? <Text variant="secondary">{offline && downloaded ? "Manual changes sync when connected. Estimates refresh after sync." : "Refresh to review the latest inputs."}</Text> : null}
      {busy ? <Text variant="secondary">Saving…</Text> : null}
      <View pointerEvents={busy || (offline && !downloaded) || stale ? "none" : "auto"} className="gap-3">
        {editor?.type === "setup" ? <Setup {...props} />
          : editor?.type === "income" ? <IncomeForm {...props} row={editor.row} />
          : editor?.type === "sale" ? <SaleForm {...props} row={editor.row} />
          : editor?.type === "expenses" ? <Expenses {...props} row={editor.row} />
          : editor?.type === "file" ? <Filing {...props} /> : (
          <>
            <Text variant="secondary">{ready ? `${at(filingOptions, profile.filingStatus!)} · ${profile.residentState}${profile.residentLocality ? " · NYC" : ""}` : "Confirm your filing status and residence for this year."}</Text>
            {!filed ? <Button variant={ready ? "secondary" : "primary"} label={ready ? "Setup & withholding" : `Set up ${year}`} onPress={() => open({ type: "setup" })} /> : null}
            {ready ? <>
              <Text weight="medium">Income & deductions</Text>
              {!!activities.length && <Text variant="secondary">
                Income after recorded expenses · {dollars(sumMoney(activities.map(item => item.profit)))}
              </Text>}
              {!!(data.gains.length || data.sales.length) && <Text variant="secondary">
                Net sales gain or loss · {dollars(sumMoney([
                  ...data.gains.map(item => item.proceeds - item.basis), ...data.sales.map(item => item.amount),
                ]))}
              </Text>}
              {!activities.length && !data.gains.length && !data.sales.length ?
                <Text variant="secondary">No income entered. Add a source or review a document.</Text> : null}
              {activities.map((row) => {
                const business = incomeType(row) === "schedule_c";
                return (
                  <View key={row.id} className="gap-1.5">
                    <Text weight="medium">{row.label} · {dollars(row.profit)}</Text>
                    <Text variant="secondary">{at(incomeKinds, incomeType(row))} · {data.entities.find((e) => e.id === row.entityId)?.name ?? "Check entity"} · {row.posted ? "Correct in Documents" : "Manual"}</Text>
                    {business ? <Text variant="secondary">{row.grossReceipts == null ? "Net only · add gross receipts before itemizing." : `${dollars(row.grossReceipts)} gross · ${dollars(row.expenses ?? 0)} deducted`}</Text> : null}
                    {!filed ? <View className="flex-row flex-wrap gap-2">
                      {!row.posted ? <Button size="sm" variant="secondary" label="Correct" onPress={() => open({ type: "income", row })} /> : null}
                      {business && row.grossReceipts != null ? <Button size="sm" variant="secondary" label="Itemize expenses" onPress={() => open({ type: "expenses", row })} /> : null}
                    </View> : null}
                  </View>
                );
              })}
              {data.gains.map((row) => (
                <View key={row.id} className="gap-1.5">
                  <Text>{row.description} · {dollars(row.proceeds - row.basis)}</Text>
                  <Text variant="secondary">{row.term}-term · {dollars(row.basis)} basis · {row.posted ? "Correct in Documents" : "Manual"}</Text>
                  {!filed && !row.posted ? <Button variant="secondary" size="sm" label="Correct sale" onPress={() => open({ type: "sale", row })} /> : null}
                </View>
              ))}
              {data.sales.map((sale) => <Text key={sale.id} variant="secondary">Sale event · {sale.date.slice(0, 10)} · {dollars(sale.amount)}</Text>)}
              {!filed ? <View className="flex-row flex-wrap gap-2">
                <Button size="sm" label="Add income" onPress={() => open({ type: "income" })} />
                <Button size="sm" variant="secondary" label="Add sale" onPress={() => open({ type: "sale" })} />
              </View> : null}
              {businesses.length ? <>
                <Text variant="secondary">Schedule C expenses · {reviewed ? "Reviewed" : "Needs review"}</Text>
                {!filed ? <Button variant="secondary" label={reviewed ? "Reopen review" : "Mark deductions reviewed"} onPress={() => save(() => ({
                  path: "business-expenses/reviewed", method: "POST", values: { reviewed: !reviewed },
                }), reviewed ? undefined : `Have you checked deductions for all ${year} businesses, including any net-only amounts?`)} /> : null}
              </> : null}
            </> : null}
            {ready || filed ? <>
              <Text weight="medium">{filed ? `Filed ${filed}` : "No filing date recorded"}</Text>
              <Button variant="secondary" disabled={offline || syncing} label={filed ? "Correct filed status" : "Record filed return"} onPress={() => open({ type: "file" })} />
            </> : null}
          </>
        )}
      </View>
      {error ? <Text accessibilityRole="alert" tone="destructive">{error}</Text> : null}
      {editor ? <Button variant="ghost" disabled={busy} label="Cancel" onPress={() => open(null)} /> : null}
      {stale || error ? <Button variant="secondary" disabled={busy || offline} label="Discard edits & refresh" onPress={() => { open(null); void query.refetch(); }} /> : null}
    </View>
  );
}
