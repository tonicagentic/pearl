import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import type {
  StatementAction,
  StatementDetail,
  StatementSnapshot,
} from "@/lib/finance/statement-types";
import { fetchStatement, fetchStatements, saveStatement } from "@/src/finance-statements";
import { useNetworkStatus } from "@/src/network-status";
import { decimal, StatementForm, StatementLines } from "./statement-form";

function Snapshot({ data }: { data: StatementSnapshot }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <View className="gap-2 rounded-2xl border border-border p-3">
      <Text weight="medium">Closed {new Date(data.closedAt).toLocaleDateString()} · v{data.revision}</Text>
      <Text variant="secondary">{data.start} – {data.end} · {data.lineCount} lines</Text>
      <Text variant="secondary">
        {data.currency} {decimal(data.openingCents)} → {decimal(data.endingCents)}{data.liability ? " owed" : ""}
      </Text>
      <Button
        label={expanded ? "Hide snapshot" : "View snapshot"}
        variant="secondary"
        size="sm"
        onPress={() => setExpanded(!expanded)}
      />
      {expanded && (
        <>
          <StatementLines rows={data.matches} liability={data.liability} />
          {data.csv && (
            <>
              <Text weight="medium">Statement CSV</Text>
              <StatementLines rows={data.csv} liability={data.liability} />
            </>
          )}
        </>
      )}
    </View>
  );
}

type Save = (action: StatementAction) => void;

function MatchLines({ data, disabled, save }: { data: StatementDetail; disabled: boolean; save: Save }) {
  const [limit, setLimit] = useState(30);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [choosing, setChoosing] = useState("");
  const unmatched = new Set(data.unmatchedIds);
  const posted = onlyOpen ? data.posted.filter((p) => unmatched.has(p.id)) : data.posted;
  const version = { id: data.id, revision: data.revision };
  const amount = (cents: number) => decimal(data.liability ? -cents : cents);
  const unmatch = (transactionId: string) => save({ ...version, action: "unmatch", transactionId });
  const matches = new Map(data.matches.map((m) => [m.id, m]));
  const candidatesByKey = new Map<string, number[]>();
  for (const index of data.unmatchedCsv) {
    const row = data.csv![index];
    const key = `${row.date}/${row.cents}`;
    const entries = candidatesByKey.get(key);
    if (entries) entries.push(index);
    else candidatesByKey.set(key, [index]);
  }
  return (
    <View className="gap-3">
      {data.stale.map((m) => (
        <View key={m.id} className="gap-1">
          <Text tone="destructive">Prior match changed or missing: {m.date} · {amount(m.cents)} · {m.memo}</Text>
          <Button label="Release old match" size="sm" variant="secondary" disabled={disabled} onPress={() => unmatch(m.id)} />
        </View>
      ))}
      <Text variant="label" weight="medium">Posted lines · {data.posted.length - unmatched.size} of {data.posted.length} matched</Text>
      <Text variant="secondary" tone="muted">
        {data.liability ? "Charges increase the amount owed. Payments and refunds reduce it. " : ""}
        Check each line against your statement. Correct missing or extra activity in the register before closing.
      </Text>
      <Button label={onlyOpen ? "Show all posted" : "Show unmatched only"} variant="quiet" size="sm" onPress={() => setOnlyOpen(!onlyOpen)} />
      {posted.slice(0, limit).map((line) => {
        const match = matches.get(line.id);
        const candidates = candidatesByKey.get(`${line.date}/${line.cents}`) ?? [];
        return (
          <View key={line.id} className="gap-1 rounded-xl border border-border p-3">
            <Text weight="medium">{line.memo || "Untitled"}</Text>
            <Text variant="secondary">{line.date} · {amount(line.cents)}</Text>
            {match ? (
              unmatched.has(line.id) ? <Text tone="destructive">Release the previous match first.</Text> : (
                <>
                  {match.csvIndex !== null && (
                    <Text variant="secondary">CSV #{match.csvIndex + 1} · {data.csv?.[match.csvIndex].memo}</Text>
                  )}
                  <Button label="Matched · Undo" size="sm" variant="quiet" disabled={disabled} onPress={() => unmatch(line.id)} />
                </>
              )
            ) : data.csv ? (
              candidates.length > 1 && choosing !== line.id ? (
                <Button
                  label={`Choose from ${candidates.length} CSV lines`}
                  variant="secondary"
                  size="sm"
                  onPress={() => setChoosing(line.id)}
                />
              ) : candidates.length ? candidates.map((index) => (
                <Button
                  key={index}
                  label={`Match CSV #${index + 1} · ${data.csv?.[index].memo || "Untitled"}`}
                  variant="secondary"
                  disabled={disabled}
                  onPress={() => {
                    setChoosing("");
                    save({ ...version, action: "match", line, csvIndex: index });
                  }}
                />
              )) : <Text tone="destructive" variant="secondary">No available CSV line with this date and amount.</Text>
            ) : (
              <Button
                label="Match to statement"
                size="sm"
                variant="secondary"
                disabled={disabled}
                onPress={() => save({ ...version, action: "match", line, csvIndex: null })}
              />
            )}
          </View>
        );
      })}
      {limit < posted.length && (
        <Button label="Show more posted lines" variant="secondary" onPress={() => setLimit(limit + 50)} />
      )}
      {data.csv && data.unmatchedCsv.length > 0 && (
        <>
          <Text weight="medium">Unmatched CSV lines</Text>
          <StatementLines liability={data.liability} rows={data.unmatchedCsv.map((i) => data.csv![i])} indices={data.unmatchedCsv} />
        </>
      )}
    </View>
  );
}

function Detail({ data, disabled, save, edit }: {
  data: StatementDetail;
  disabled: boolean;
  save: Save;
  edit: () => void;
}) {
  function confirm(action: "close" | "reopen") {
    const closing = action === "close";
    Alert.alert(closing ? "Close this statement?" : "Reopen this statement?", closing
      ? "Confirm you checked every posted line and both balances against the original statement. Pearl will save a snapshot."
      : "The closed snapshot stays in history. Check corrections and explicitly close the draft again.", [
      { text: "Cancel", style: "cancel" },
      { text: closing ? "Close statement" : "Reopen", onPress: () => save({ action, id: data.id, revision: data.revision }) },
    ]);
  }
  return (
    <View className="gap-3">
      {data.closedAt ? (
        <>
          {data.changed && (
            <>
              <Text tone="destructive">Posted activity or account details changed after closing. Reopen to check the changes.</Text>
              {data.exceptions.map((e) => <Text key={e} variant="secondary">{e}</Text>)}
            </>
          )}
          <Snapshot data={{ ...data, closedAt: data.closedAt }} />
          <Button label="Reopen statement" variant="secondary" disabled={disabled} onPress={() => confirm("reopen")} />
        </>
      ) : (
        <>
          <Text variant="label" weight="medium">Draft · {data.start} – {data.end}</Text>
          <View className="gap-1 rounded-2xl border border-border p-3">
            <Text variant="secondary">{data.currency} · {data.liability ? "Amount owed" : "Account balance"}</Text>
            <Text>Opening: {decimal(data.openingCents)}</Text>
            <Text>Matched change: {decimal(data.activityCents)}</Text>
            <Text>Calculated ending: {decimal(data.calculatedCents)}</Text>
            <Text>Printed ending: {decimal(data.endingCents)}</Text>
            <Text weight="semibold">Difference: {decimal(data.differenceCents)}</Text>
            {data.exceptions.map((e) => <Text key={e} tone="destructive" variant="secondary">{e}</Text>)}
          </View>
          <Button label="Edit statement details" variant="secondary" disabled={disabled} onPress={edit} />
          <Button label="Close statement" disabled={disabled || data.exceptions.length > 0} onPress={() => confirm("close")} />
          <MatchLines data={data} disabled={disabled} save={save} />
        </>
      )}
      {data.history.length > 0 && <Text weight="medium">Previous closes</Text>}
      {data.history.map((s) => <Snapshot key={s.revision} data={s} />)}
    </View>
  );
}

export function StatementPanel({ accountId }: { accountId: string }) {
  const { offline } = useNetworkStatus();
  const client = useQueryClient();
  const [id, setId] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const key = ["finances-statements", accountId] as const;
  const list = useQuery({ queryKey: key, queryFn: () => fetchStatements(accountId), staleTime: 0 });
  const detail = useQuery({
    queryKey: [...key, id],
    queryFn: () => fetchStatement(accountId, id),
    enabled: Boolean(id),
    staleTime: 0,
  });
  const refresh = useCallback(() =>
    client.invalidateQueries({ queryKey: ["finances-statements", accountId] }), [accountId, client]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const failed = list.error || detail.error;
  const { pending } = useFinanceState();
  const disabled = saving || offline || pending || Boolean(failed) || detail.isFetching;

  async function save(action: StatementAction) {
    if (disabled) return;
    setSaving(true);
    setError("");
    try {
      const saved = await saveStatement(accountId, action);
      setEditing(false);
      setId(saved.id);
      // Matching only changes this draft. Never invalidate the register or
      // recalculate bank totals as a side effect of statement verification.
      if (action.action === "match" || action.action === "unmatch") {
        await detail.refetch();
      } else {
        await refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this statement.");
      await refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <View className="gap-3">
      {offline && <Text tone="muted">Offline. Reconnect to check posted activity or save changes.</Text>}
      {!offline && pending && <Text tone="muted">Finish syncing financial edits before reconciling.</Text>}
      {failed && <Text tone="destructive">{failed.message}</Text>}
      {error ? <Text tone="destructive">{error}</Text> : null}
      {(saving || (!offline && (list.isPending || (id && detail.isPending)))) ? <ActivityIndicator /> : null}
      {!editing && (
        <View className="flex-row flex-wrap gap-2">
          {id && (
            <Button label="All statements" variant="secondary" size="sm" disabled={saving} onPress={() => { setId(""); setError(""); }} />
          )}
          <Button label="Refresh" variant="quiet" size="sm" disabled={saving || offline} onPress={() => { setError(""); void refresh(); }} />
        </View>
      )}
      {editing && list.data ? (
        <StatementForm
          accountId={accountId}
          currency={list.data.currency}
          liability={list.data.liability}
          current={detail.data}
          disabled={disabled}
          onSave={save}
          onCancel={() => { setEditing(false); setError(""); }}
        />
      ) : id ? (
        detail.data && <Detail data={detail.data} disabled={disabled} save={save} edit={() => setEditing(true)} />
      ) : list.data ? (
        <>
          <Text tone="muted">Compare posted activity with a bank or card statement. Each match saves to the draft. Transaction review does not match lines here.</Text>
          <Button label="New statement" disabled={disabled} onPress={() => { setEditing(true); setError(""); }} />
          {list.data.statements.map((s) => (
            <View key={s.id} className="gap-2 rounded-2xl border border-border p-3">
              <Text weight="medium">{s.start} – {s.end}</Text>
              <Text variant="secondary">{s.lineCount} lines · {s.closedAt ? "Closed" : "Draft"}</Text>
              {s.changed && <Text tone="destructive">Changed since closing · check corrections</Text>}
              <Button label={s.closedAt ? "View statement" : "Resume draft"} variant="secondary" disabled={saving} onPress={() => { setId(s.id); setError(""); }} />
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
}
