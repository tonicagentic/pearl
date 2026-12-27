import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";
import { randomUUID } from "expo-crypto";
import { Text } from "@/components/ui/text";
import { useNetworkStatus } from "@/src/network-status";
import {
  createManualDocument, fetchFilingReview, uploadDocument, updateDocument, shareWorkpapers,
  type FilingDocument, type FilingReview,
} from "@/src/finance-tax-documents";
import { RetryBanner } from "@/components/ui/retry-banner";
import { FinanceTargetPicker } from "./finance-target-picker";
import { FinanceButton as Button, FinanceAddRow, FinanceCard, FinanceDivider, FinanceEmpty, FinanceRow, FinanceSection, FinanceSheet } from "./finance-ui";
import { jurisdictionLabel } from "./finances-tax-summary-sections";
import { BoxSummary, dollars, TaxBoxEditor, TaxField, TaxStatus } from "./tax-box-editor";

type Props = { year: number; onChange: () => void };
type Run = (job: () => Promise<void>, refresh?: boolean) => void;

function confirm(title: string, message: string, label: string, proceed: () => void) {
  Alert.alert(title, message, [{ text: "Cancel", style: "cancel" }, { text: label, onPress: proceed }]);
}

const kinds = { w2: "W-2", "1099_nec": "1099-NEC", "1099_int": "1099-INT", "1099_div": "1099-DIV",
  "1099_b": "1099-B", consolidated_1099: "Consolidated 1099" };
const privacy = "Pearl stores this file privately and sends its contents to an AI provider for extraction. Verify all boxes. You can also enter them manually without uploading.";

function Entities({ entities, value, choose, disabled }: {
  entities: FilingReview["entities"]; value: string | null; choose: (id: string) => void; disabled: boolean;
}) {
  return <FinanceTargetPicker label="Recipient" options={entities} value={value ?? ""} onChange={choose}
    disabled={disabled} allowEmpty={false} emptyLabel="Choose one" />;
}

function DocumentReview({ doc, entities, busy, connected, run }: {
  doc: FilingDocument; entities: FilingReview["entities"]; busy: boolean; connected: boolean; run: Run;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const entity = entities.find((e) => e.id === doc.entityId);
  const posted = doc.status === "committed";
  const mismatch = doc.detectedYear != null && doc.detectedYear !== doc.year;
  const locked = busy || editing !== null;
  const accepted = doc.lines.filter((line) => line.status === "accepted");
  const withholding = doc.withholding.map((item) => `${jurisdictionLabel(item.code)}: ${dollars(item.before)} → ${dollars(item.after)}`).join("\n");
  const canCommit = doc.status === "ready" && entity && !mismatch && accepted.length > 0 &&
    !doc.lines.some((line) => line.status === "pending");
  function commit(confirmSeparateIncome: boolean) {
    run(async () => {
      const result = await updateDocument(doc, "POST", "/commit", {
        entityId: doc.entityId, withholding: doc.withholding, confirmSeparateIncome,
      });
      if (result.confirmSeparateIncome) {
        confirm("Possible duplicate income", `There are already similar ${doc.year} entries. Check manual estimates and other documents. Only continue if these boxes are additional income or sales.`,
          "Add separately", () => commit(true));
      }
    });
  }
  const editingLine = doc.lines.find((line) => line.id === editing);
  return (
    <FinanceCard>
      <View className="flex-row items-start justify-between gap-3">
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="detail" weight="semibold">{doc.payerName || doc.fileName}</Text>
          <Text variant="caption">{kinds[doc.formKind as keyof typeof kinds] ?? "Tax form"} · {entity?.name ?? "No recipient"}</Text>
        </View>
        <TaxStatus status={doc.status} />
      </View>
      {doc.error && doc.status !== "rejected" && <Text variant="secondary" tone="destructive" accessibilityRole="alert">{doc.error}</Text>}
      {posted ? (
        <>
          {doc.lines.filter((l) => l.status === "committed").map((line) => (
            <View key={line.id} className="gap-3"><FinanceDivider inset={0} /><BoxSummary line={line} /></View>
          ))}
          {connected && doc.canReopen && (
            <Button disabled={busy} label="Correct this form" variant="secondary" onPress={() =>
              confirm("Reopen for correction?", "Pearl will reverse this form’s unchanged entries and restore previous withholding. Review and add the corrected boxes again.",
                "Reopen", () => run(async () => { await updateDocument(doc, "DELETE", "/commit"); }))} />
          )}
        </>
      ) : doc.status === "rejected" && doc.entityId ? (
        <Button label="Restore draft" variant="secondary" disabled={busy || !doc.entityId}
          onPress={() => run(async () => { await updateDocument(doc, "PATCH", "", { entityId: doc.entityId }); })} />
      ) : (
        <>
          <Entities entities={entities} value={doc.entityId} disabled={locked} choose={(entityId) => {
            if (entityId !== doc.entityId) confirm("Change recipient?", "All boxes will need review again.", "Change", () =>
              run(async () => { await updateDocument(doc, "PATCH", "", { entityId }); }));
          }} />
          {doc.lines.map((line) => (
            <View className="gap-3" key={line.id}>
              <FinanceDivider inset={0} />
              <BoxSummary line={line} />
              <View className="flex-row flex-wrap gap-2">
                <Button size="sm" variant="secondary" label="Review" disabled={locked || !entity || mismatch} onPress={() => setEditing(line.id)} />
                {line.status !== "rejected" && (
                  <Button size="sm" variant="ghost" label="Exclude" disabled={locked || !entity} onPress={() => run(async () => {
                    await updateDocument(doc, "PATCH", "/lines", { lineId: line.id, status: "rejected" });
                  })} />
                )}
              </View>
            </View>
          ))}
          <Button disabled={locked || !entity || mismatch} label="Add box" variant="secondary" onPress={() => setEditing("new")} />
          {withholding ? <Text variant="caption">Adding this form replaces your {doc.year} withholding with the totals from your forms. Exclude withholding boxes that are already counted.{"\n"}{withholding}</Text> : null}
          {connected && canCommit && (
            <Button disabled={locked} label={`Add ${accepted.length} accepted ${accepted.length === 1 ? "box" : "boxes"} to ${doc.year}`}
              onPress={() => confirm(`Add to ${entity.name} · ${doc.year}?`,
                `Check the year, amounts, and recipient against the original. Exclude income you already entered. This doesn’t file your return.${withholding ? `\nReplace year withholding:\n${withholding}` : ""}`,
                "Add", () => commit(false))} />
          )}
          <View className="flex-row flex-wrap gap-2">
            {connected && !doc.manual && (
              <Button variant="secondary" size="sm" disabled={locked} label="Read file again" onPress={() =>
                confirm("Replace draft boxes?", `${privacy} A successful retry replaces your draft edits.`, "Retry", () =>
                  run(async () => { await updateDocument(doc, "POST", "/reextract", { extract: true, replaceDraft: true }); }))} />
            )}
            <Button variant="ghost" size="sm" disabled={locked} label="Discard form" onPress={() =>
              confirm("Discard this form?", "It stays out of your totals. The original file isn’t deleted.", "Discard", () =>
                run(async () => { await updateDocument(doc, "DELETE", ""); }))} />
          </View>
          <FinanceSheet open={editing !== null} onClose={() => { if (!busy) setEditing(null); }}
            title={editingLine ? "Review box" : "Add box"}>
            {editingLine ? (
              <TaxBoxEditor busy={busy} line={editingLine}
                save={(fields) => run(async () => {
                  await updateDocument(doc, "PATCH", "/lines", { lineId: editingLine.id, ...fields, status: "accepted" });
                  setEditing(null);
                })} />
            ) : editing === "new" ? (
              <TaxBoxEditor busy={busy} save={(fields) => run(async () => {
                await updateDocument(doc, "POST", "/lines", { ...fields, status: "accepted" });
                setEditing(null);
              })} />
            ) : null}
          </FinanceSheet>
        </>
      )}
    </FinanceCard>
  );
}

/** Render inside the workspace ScrollView. Never carry a draft across filing years. */
export function TaxFilingPanel(props: Props) {
  return <FilingYear key={props.year} {...props} />;
}

function FilingYear({ year, onChange }: Props) {
  const { offline } = useNetworkStatus();
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const [entityId, choose] = useState("");
  const [adding, setAdding] = useState(false);
  const [manual, setManual] = useState("");
  const [kind, setKind] = useState("");
  const [payer, setPayer] = useState("");
  const review = useQuery({
    queryKey: ["finances-tax-documents", year],
    queryFn: () => fetchFilingReview(year),
    enabled: !offline, staleTime: 0, gcTime: 0,
  });
  const { pending, ready } = useFinanceState();
  const connected = !offline && !pending && !review.isFetching;
  const busy = (offline && !ready) || working || review.isError;
  const run: Run = async (job, refresh = true) => {
    if (busy) return;
    setWorking(true);
    setMessage("");
    try {
      await job();
      if (refresh && !offline) {
        await review.refetch();
        onChange();
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Could not complete this action.";
      setMessage(reason);
      Alert.alert("Check tax documents", reason);
      if (refresh && !offline) await review.refetch();
    } finally {
      setWorking(false);
    }
  };
  const data = review.data;
  const recipient = entityId || (data?.entities.length === 1 ? data.entities[0].id : "");
  const closeAdd = () => { if (!working) { setAdding(false); setManual(""); } };
  return (
    <View className="gap-6">
      {(offline || pending) && <Text variant="secondary">Drafts stay on this device until they sync. Connect and sync before uploading, adding forms, or sharing.</Text>}
      {review.isError && !offline ? <RetryBanner message="Couldn’t refresh your documents." onPress={() => void review.refetch()} /> : null}
      {(review.isFetching && !data) || working ? <ActivityIndicator /> : null}
      {message ? <Text variant="secondary" accessibilityRole="alert">{message}</Text> : null}
      {data && (
        <>
          <FinanceSection title="Checklist" action={{ label: "Refresh", disabled: offline || working, onPress: () => void review.refetch() }}>
            <FinanceCard className="gap-2">
              {data.checklist.map((item, index) => <Text variant="secondary" tone="default" key={index}>• {item}</Text>)}
              <Text variant="caption">Double-check your payers, cost basis, deductions, and payments. This list can’t confirm your return is complete.</Text>
            </FinanceCard>
          </FinanceSection>
          <FinanceSection title="Tax documents">
            {data.documents.map((doc) => (
              <DocumentReview key={`${doc.id}:${doc.revision}`} doc={doc} entities={data.entities} busy={busy} connected={connected} run={run} />
            ))}
            <FinanceCard flush>
              {!data.documents.length && <FinanceEmpty title="No documents yet" detail="Add your W-2s and 1099s." />}
              <FinanceAddRow divider={!data.documents.length} label="Add document" disabled={busy} onPress={() => setAdding(true)} />
            </FinanceCard>
          </FinanceSection>
          <FinanceSection title="Share with an accountant" detail="Pearl doesn’t file returns or pay taxes.">
            <FinanceCard flush>
              <FinanceRow title="Share private workpapers" subtitle="A summary of your income, deductions, and payments"
                disabled={busy || !connected} onPress={() =>
                  confirm(`Share ${year} workpapers?`, "Contains private payer names, amounts, deductions, payments and unresolved items. Original files are excluded. Choose a trusted recipient or save privately.",
                    "Continue", () => run(() => shareWorkpapers(year), false))} />
            </FinanceCard>
          </FinanceSection>
          <FinanceSheet open={adding} onClose={closeAdd} title={manual ? "Enter form manually" : "Add document"}>
            <Entities entities={data.entities} value={recipient} choose={choose} disabled={busy} />
            {manual ? (
              <>
                <FinanceTargetPicker label="Form" value={kind} onChange={setKind} allowEmpty={false} emptyLabel="Choose a form"
                  options={Object.entries(kinds).map(([id, name]) => ({ id, name }))} />
                <TaxField label="Employer or payer" value={payer} change={setPayer} />
                <Button disabled={busy || !kind || !recipient || !payer.trim()} label="Create draft" onPress={() => run(async () => {
                  await createManualDocument(year, recipient, payer.trim(), kind, manual);
                  setManual(""); setPayer(""); setKind(""); setAdding(false);
                })} />
                <Button variant="ghost" disabled={busy} label="Back" onPress={() => setManual("")} />
              </>
            ) : (
              <>
                <Button disabled={busy || !connected || !recipient} label="Upload PDF or CSV" onPress={() =>
                  confirm(`Read ${year} boxes?`, `${privacy} Maximum 4 MB.`, "Choose file", () => run(async () => {
                    const result = await uploadDocument(year, recipient);
                    if (result?.duplicate) setMessage("This file is already here. Review the existing form.");
                    if (result) setAdding(false);
                  }))} />
                <Button disabled={busy || !recipient} label="Enter form manually" variant="secondary" onPress={() => setManual(randomUUID())} />
              </>
            )}
          </FinanceSheet>
        </>
      )}
    </View>
  );
}
