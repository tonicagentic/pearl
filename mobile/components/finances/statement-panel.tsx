import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useFinanceQuery as useQuery, useFinanceState } from "@/src/offline/finance-query";

import { Badge } from "@/components/ui/badge";
import { Text } from "@/components/ui/text";
import type {
  StatementAction,
  StatementDetail,
  StatementSnapshot,
} from "@/lib/finance/statement-types";
import { fetchStatement, fetchStatements, saveStatement } from "@/src/finance-statements";
import { useNetworkStatus } from "@/src/network-status";
import {
  FinanceButton as Button, AmountRow, Disclosure, FinanceAddRow, FinanceCard, FinanceDivider, FinanceEmpty, FinanceRow, FinanceSection,
  FinanceSheet, ProgressBar, financeDate, tabular,
} from "./finance-ui";
import { StatementForm, StatementLines, statementMoney } from "./statement-form";

const range = (s: { start: string; end: string }) => `${financeDate(s.start)} – ${financeDate(s.end, { year: true })}`;

function Snapshot({ data }: { data: StatementSnapshot }) {
  const amount = (cents: number) => statementMoney(cents, data.currency);
  return (
    <FinanceCard>
      <View className="gap-0.5">
        <Text variant="detail" weight="semibold">{range(data)}</Text>
        <Text variant="caption">Closed {financeDate(data.closedAt, { year: true })} · {data.lineCount} transactions</Text>
      </View>
      <AmountRow label={data.liability ? "Opening amount owed" : "Opening balance"} value={amount(data.openingCents)} />
      <AmountRow label={data.liability ? "Ending amount owed" : "Ending balance"} value={amount(data.endingCents)} />
      <Disclosure label="View snapshot">
        <StatementLines rows={data.matches} liability={data.liability} currency={data.currency} />
        {data.csv && (
          <>
            <Text variant="secondary" weight="semibold" tone="default">Statement CSV</Text>
            <StatementLines rows={data.csv} liability={data.liability} currency={data.currency} />
          </>
        )}
      </Disclosure>
    </FinanceCard>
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
  const amount = (cents: number) => statementMoney(data.liability ? -cents : cents, data.currency);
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
  const matched = data.posted.length - unmatched.size;
  return (
    <FinanceSection title="Transactions" detail={`${matched} of ${data.posted.length} matched`}
      action={{ label: onlyOpen ? "Show all" : "Unmatched only", onPress: () => setOnlyOpen(!onlyOpen) }}>
      {data.posted.length > 0 && <ProgressBar value={matched / data.posted.length} />}
      <Text variant="caption" className="px-1">
        {data.liability ? "Charges increase what you owe. Payments and refunds reduce it. " : ""}
        Check each transaction against your statement before closing.
      </Text>
      {data.stale.map((m) => (
        <FinanceCard key={m.id} className="items-start gap-2">
          <Text variant="secondary" tone="destructive">This match changed or is missing: {m.memo} · {financeDate(m.date)} · {amount(m.cents)}</Text>
          <Button label="Remove old match" size="sm" variant="secondary" disabled={disabled} onPress={() => unmatch(m.id)} />
        </FinanceCard>
      ))}
      <FinanceCard flush>
        {posted.length === 0 && <FinanceEmpty title={onlyOpen ? "Everything is matched" : "No transactions in this period"} />}
        {posted.slice(0, limit).map((line, i) => {
          const match = matches.get(line.id);
          const candidates = candidatesByKey.get(`${line.date}/${line.cents}`) ?? [];
          return (
            <View key={line.id}>
              {i > 0 && <FinanceDivider />}
              <View className="gap-2 px-4 py-3">
                <View className="flex-row items-start justify-between gap-3">
                  <View className="min-w-0 flex-1">
                    <Text variant="detail" weight="medium" numberOfLines={1}>{line.memo || "Untitled"}</Text>
                    <Text variant="caption">{financeDate(line.date)}</Text>
                  </View>
                  <Text variant="detail" weight="medium" style={tabular}>{amount(line.cents)}</Text>
                </View>
                {match ? (
                  unmatched.has(line.id) ? <Text variant="secondary" tone="destructive">Remove the previous match first.</Text> : (
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Badge label="Matched" tone="success" />
                      {match.csvIndex !== null && (
                        <Text variant="caption">CSV #{match.csvIndex + 1} · {data.csv?.[match.csvIndex].memo}</Text>
                      )}
                      <Button label="Undo" accessibilityLabel={`Undo match for ${line.memo || "transaction"}`} size="sm"
                        variant="ghost" disabled={disabled} onPress={() => unmatch(line.id)} />
                    </View>
                  )
                ) : data.csv ? (
                  candidates.length > 1 && choosing !== line.id ? (
                    <Button label={`Choose from ${candidates.length} CSV lines`} variant="secondary" size="sm"
                      onPress={() => setChoosing(line.id)} />
                  ) : candidates.length ? candidates.map((index) => (
                    <Button key={index} size="sm" label={`Match CSV #${index + 1} · ${data.csv?.[index].memo || "Untitled"}`}
                      variant="secondary" disabled={disabled}
                      onPress={() => {
                        setChoosing("");
                        save({ ...version, action: "match", line, csvIndex: index });
                      }} />
                  )) : <Text tone="destructive" variant="secondary">No CSV line with this date and amount.</Text>
                ) : (
                  <Button label="Match to statement" size="sm" variant="secondary" disabled={disabled}
                    onPress={() => save({ ...version, action: "match", line, csvIndex: null })} />
                )}
              </View>
            </View>
          );
        })}
      </FinanceCard>
      {limit < posted.length && (
        <Button label="Show more transactions" variant="secondary" onPress={() => setLimit(limit + 50)} />
      )}
      {data.csv && data.unmatchedCsv.length > 0 && (
        <FinanceCard>
          <Text variant="detail" weight="semibold">Unmatched CSV lines</Text>
          <StatementLines liability={data.liability} currency={data.currency}
            rows={data.unmatchedCsv.map((i) => data.csv![i])} indices={data.unmatchedCsv} />
        </FinanceCard>
      )}
    </FinanceSection>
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
      ? "Confirm that every transaction and both balances match your bank statement. Pearl will save a snapshot."
      : "The closed snapshot stays in history. Close the statement again when you’re done.", [
      { text: "Cancel", style: "cancel" },
      { text: closing ? "Close statement" : "Reopen", onPress: () => save({ action, id: data.id, revision: data.revision }) },
    ]);
  }
  const amount = (cents: number) => statementMoney(cents, data.currency);
  return (
    <View className="gap-5">
      {data.closedAt ? (
        <>
          {data.changed && (
            <FinanceCard className="gap-1">
              <Text variant="secondary" tone="destructive">Transactions or account details changed after closing. Reopen to check them.</Text>
              {data.exceptions.map((e) => <Text key={e} variant="secondary">{e}</Text>)}
            </FinanceCard>
          )}
          <Snapshot data={{ ...data, closedAt: data.closedAt }} />
          <Button label="Reopen statement" variant="secondary" disabled={disabled} onPress={() => confirm("reopen")} />
        </>
      ) : (
        <>
          <FinanceCard>
            <View className="flex-row items-center justify-between gap-3">
              <Text variant="detail" weight="semibold" className="min-w-0 flex-1">{range(data)}</Text>
              <Badge label="Draft" tone="warning" />
            </View>
            <AmountRow label={data.liability ? "Opening amount owed" : "Opening balance"} value={amount(data.openingCents)} />
            <AmountRow label="Matched activity" value={amount(data.activityCents)} />
            <AmountRow label="Calculated ending" value={amount(data.calculatedCents)} />
            <AmountRow label="Statement ending" value={amount(data.endingCents)} />
            <AmountRow label="Difference" value={amount(data.differenceCents)} strong
              tone={data.differenceCents ? "destructive" : "default"} />
            {data.exceptions.map((e) => <Text key={e} tone="destructive" variant="secondary">{e}</Text>)}
            <Button label="Close statement" disabled={disabled || data.exceptions.length > 0} onPress={() => confirm("close")} />
            <Button label="Edit statement details" variant="ghost" size="sm" disabled={disabled} onPress={edit} />
          </FinanceCard>
          <MatchLines data={data} disabled={disabled} save={save} />
        </>
      )}
      {data.history.length > 0 && (
        <FinanceSection title="Previous closes">
          {data.history.map((s) => <Snapshot key={s.revision} data={s} />)}
        </FinanceSection>
      )}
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
    <View className="gap-4">
      {offline && <Text variant="secondary">Reconnect to check or update statements.</Text>}
      {!offline && pending && <Text variant="secondary">Wait for your changes to sync before updating statements.</Text>}
      {failed && <Text variant="secondary" tone="destructive">{failed.message}</Text>}
      {error && !editing ? <Text variant="secondary" tone="destructive">{error}</Text> : null}
      {(saving || (!offline && (list.isPending || (id && detail.isPending)))) ? <ActivityIndicator /> : null}
      {id || !list.data ? (
        <View className="flex-row flex-wrap gap-2">
          {id && (
            <Button label="All statements" variant="secondary" size="sm" disabled={saving} onPress={() => { setId(""); setError(""); }} />
          )}
          <Button label="Refresh" variant="ghost" size="sm" disabled={saving || offline} onPress={() => { setError(""); void refresh(); }} />
        </View>
      ) : null}
      {id ? (
        detail.data && <Detail data={detail.data} disabled={disabled} save={save} edit={() => setEditing(true)} />
      ) : list.data ? (
        <FinanceSection title="Statements" action={{ label: "Refresh", disabled: saving || offline,
          onPress: () => { setError(""); void refresh(); } }}>
          <FinanceCard flush>
            {list.data.statements.length === 0 && (
              <FinanceEmpty title="No statements yet" detail="Compare your transactions with a bank or card statement." />
            )}
            {list.data.statements.map((s, i) => (
              <FinanceRow key={s.id} divider={i > 0} title={range(s)}
                subtitle={s.changed ? "Changed since closing" : `${s.lineCount} transactions`}
                accessibilityLabel={`${s.closedAt ? "View statement" : "Resume draft"}, ${range(s)}`}
                trailing={<Badge label={s.closedAt ? "Closed" : "Draft"} tone={s.changed ? "destructive" : s.closedAt ? "success" : "warning"} />}
                disabled={saving} onPress={() => { setId(s.id); setError(""); }} />
            ))}
            <FinanceAddRow divider label="New statement" disabled={disabled} onPress={() => { setEditing(true); setError(""); }} />
          </FinanceCard>
        </FinanceSection>
      ) : null}
      <FinanceSheet open={editing && !!list.data} onClose={() => { if (!saving) { setEditing(false); setError(""); } }}
        title={id ? "Edit statement" : "New statement"}>
        {list.data && <StatementForm
          accountId={accountId}
          currency={list.data.currency}
          liability={list.data.liability}
          current={detail.data}
          disabled={disabled}
          onSave={save}
        />}
        {error ? <Text variant="secondary" tone="destructive">{error}</Text> : null}
      </FinanceSheet>
    </View>
  );
}
