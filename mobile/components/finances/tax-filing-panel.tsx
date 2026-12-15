import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";
import { randomUUID } from "expo-crypto";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { useNetworkStatus } from "@/src/network-status";
import {
  createManualDocument, fetchFilingReview, uploadDocument, updateDocument, shareWorkpapers,
  type FilingDocument, type FilingReview,
} from "@/src/finance-tax-documents";
import { BoxSummary, dollars, TaxBoxEditor, TaxField } from "./tax-box-editor";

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
  return (
    <View className="flex-row flex-wrap gap-2">
      {entities.map((entity) => (
        <Button key={entity.id} label={entity.name} size="sm" disabled={disabled}
          accessibilityState={{ selected: value === entity.id }}
          variant={value === entity.id ? "primary" : "secondary"} onPress={() => choose(entity.id)} />
      ))}
    </View>
  );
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
  const withholding = doc.withholding.map((item) => `${item.code}: ${dollars(item.before)} → ${dollars(item.after)}`).join("\n");
  const canCommit = doc.status === "ready" && entity && !mismatch && accepted.length > 0 &&
    !doc.lines.some((line) => line.status === "pending");
  function commit(confirmSeparateIncome: boolean) {
    run(async () => {
      const result = await updateDocument(doc, "POST", "/commit", {
        entityId: doc.entityId, withholding: doc.withholding, confirmSeparateIncome,
      });
      if (result.confirmSeparateIncome) {
        confirm("Possible duplicate income", `There are already similar ${doc.year} entries. Check manual estimates and other documents. Only continue if these boxes are additional income or sales.`,
          "Post separately", () => commit(true));
      }
    });
  }
  return (
    <View className="gap-3 rounded-2xl border border-border p-3">
      <Text weight="medium">{kinds[doc.formKind as keyof typeof kinds] ?? "Tax form"} · {doc.payerName || doc.fileName}</Text>
      <Text variant="secondary" tone="muted">{doc.year} · {entity?.name ?? "Choose entity"} · {doc.status}</Text>
      {doc.error && doc.status !== "rejected" && <Text accessibilityRole="alert">{doc.error}</Text>}
      {posted ? (
        <>
          {doc.lines.filter((l) => l.status === "committed").map((line) => <BoxSummary key={line.id} line={line} />)}
          {connected && doc.canReopen && (
            <Button disabled={busy} label="Correct posted form" variant="secondary" onPress={() =>
              confirm("Reopen for correction?", "Pearl will reverse this form’s unchanged postings and restore previous withholding. Review and post the corrected boxes again.",
                "Reopen", () => run(async () => { await updateDocument(doc, "DELETE", "/commit"); }))} />
          )}
        </>
      ) : doc.status === "rejected" && doc.entityId ? (
        <Button label="Restore draft" variant="secondary" disabled={busy || !doc.entityId}
          onPress={() => run(async () => { await updateDocument(doc, "PATCH", "", { entityId: doc.entityId }); })} />
      ) : (
        <>
          <Entities entities={entities} value={doc.entityId} disabled={locked} choose={(entityId) => {
            if (entityId !== doc.entityId) confirm("Change entity?", "All boxes will need review again.", "Change", () =>
              run(async () => { await updateDocument(doc, "PATCH", "", { entityId }); }));
          }} />
          {doc.lines.map((line) => (
            <View className="gap-2 border-t border-border pt-2" key={line.id}>
              <BoxSummary line={line} />
              {editing === line.id ? (
                <TaxBoxEditor busy={busy} line={line} cancel={() => setEditing(null)}
                  save={(fields) => run(async () => {
                    await updateDocument(doc, "PATCH", "/lines", { lineId: line.id, ...fields, status: "accepted" });
                    setEditing(null);
                  })} />
              ) : (
                <View className="flex-row flex-wrap gap-2">
                  <Button size="sm" variant="secondary" label="Review / edit" disabled={locked || !entity || mismatch} onPress={() => setEditing(line.id)} />
                  {line.status !== "rejected" && (
                    <Button size="sm" variant="ghost" label="Reject" disabled={locked || !entity} onPress={() => run(async () => {
                      await updateDocument(doc, "PATCH", "/lines", { lineId: line.id, status: "rejected" });
                    })} />
                  )}
                </View>
              )}
            </View>
          ))}
          {editing === "new" ? (
            <TaxBoxEditor busy={busy} cancel={() => setEditing(null)} save={(fields) => run(async () => {
              await updateDocument(doc, "POST", "/lines", { ...fields, status: "accepted" });
              setEditing(null);
            })} />
          ) : (
            <Button disabled={locked || !entity || mismatch} label="Add box manually" variant="secondary" onPress={() => setEditing("new")} />
          )}
          {withholding ? <Text variant="secondary">Replace year withholding with all posted forms, including this one. Manual amounts are not added. Reject boxes if year totals already cover them.{"\n"}{withholding}</Text> : null}
          {connected && canCommit && (
            <Button disabled={locked} label={`Post ${accepted.length} accepted ${accepted.length === 1 ? "box" : "boxes"}`}
              onPress={() => confirm(`Post to ${entity.name} · ${doc.year}?`,
                `Verify the year, amounts and entity against the original. Exclude income already in year setup. This does not file your return.${withholding ? `\nReplace year withholding:\n${withholding}` : ""}`,
                "Post", () => commit(false))} />
          )}
          <View className="flex-row flex-wrap gap-2">
            {connected && !doc.manual && (
              <Button variant="secondary" size="sm" disabled={locked} label="Retry extraction" onPress={() =>
                confirm("Replace draft boxes?", `${privacy} A successful retry replaces your unposted edits.`, "Retry", () =>
                  run(async () => { await updateDocument(doc, "POST", "/reextract", { extract: true, replaceDraft: true }); }))} />
            )}
            <Button variant="ghost" size="sm" disabled={locked} label="Reject form" onPress={() =>
              confirm("Reject this form?", "Keep it out of your totals. This does not delete the original.", "Reject", () =>
                run(async () => { await updateDocument(doc, "DELETE", ""); }))} />
          </View>
        </>
      )}
    </View>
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
  return (
    <View className="gap-3">
      <Text weight="medium">{year} filing checklist</Text>
      {(offline || pending) && <Text>Manual drafts stay on this device until synced. Connect and sync before uploading, posting or exporting.</Text>}
      {review.isError && <Text accessibilityRole="alert">Could not refresh. Any displayed records may be outdated.</Text>}
      {(review.isFetching || working) && <ActivityIndicator />}
      <Button variant="ghost" size="sm" label="Refresh checklist" disabled={offline || working} onPress={() => void review.refetch()} />
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
      {data && (
        <>
          {data.checklist.map((item, index) => <Text variant="secondary" key={index}>• {item}</Text>)}
          <Text variant="secondary" tone="muted">Check all payers, cost basis, deductions and payments. This checklist can’t verify that a return is complete.</Text>
          <Text weight="medium">Add W-2 or 1099 · choose recipient</Text>
          <Entities entities={data.entities} value={entityId} choose={choose} disabled={busy} />
          <Button disabled={busy || !connected || !entityId} label="Upload PDF or CSV" variant="secondary" onPress={() =>
            confirm(`Extract ${year} boxes?`, `${privacy} Maximum 4 MB.`, "Choose file", () => run(async () => {
              const result = await uploadDocument(year, entityId);
              if (result?.duplicate) setMessage("This file is already here. Review the existing form.");
            }))} />
          {manual ? (
            <View className="gap-3">
              <TaxField label="Employer or payer" value={payer} change={setPayer} />
              <View className="flex-row flex-wrap gap-2">
                {Object.entries(kinds).map(([key, name]) => (
                  <Button key={key} size="sm" label={name} variant={kind === key ? "primary" : "secondary"} onPress={() => setKind(key)} />
                ))}
              </View>
              <Button disabled={busy || !kind || !entityId || !payer.trim()} label="Create draft" onPress={() => run(async () => {
                await createManualDocument(year, entityId, payer.trim(), kind, manual);
                setManual(""); setPayer(""); setKind("");
              })} />
              <Button variant="ghost" disabled={busy} label="Cancel" onPress={() => setManual("")} />
            </View>
          ) : <Button disabled={busy || !entityId} label="Enter form manually" variant="secondary" onPress={() => setManual(randomUUID())} />}
          {data.documents.map((doc) => (
            <DocumentReview key={`${doc.id}:${doc.revision}`} doc={doc} entities={data.entities} busy={busy} connected={connected} run={run} />
          ))}
          <Text weight="medium">Accountant handoff</Text>
          <Text variant="secondary" tone="muted">Workpapers only. Draft PDFs require verified year-specific forms and reconciled lines. Pearl doesn’t file or pay taxes.</Text>
          <Button disabled={busy || !connected} variant="secondary" label="Share private workpapers" onPress={() =>
            confirm(`Share ${year} workpapers?`, "Contains private payer names, amounts, deductions, payments and unresolved items. Original files are excluded. Choose a trusted recipient or save privately.",
              "Continue", () => run(() => shareWorkpapers(year), false))} />
        </>
      )}
    </View>
  );
}
