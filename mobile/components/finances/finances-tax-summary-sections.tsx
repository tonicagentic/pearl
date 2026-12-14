import { useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { router } from "expo-router";

import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import type { TaxSummaryPayload } from "@/src/finances-client";

export const usd = (value: number) =>
  value.toLocaleString("en-US", { style: "currency", currency: "USD" });

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-baseline justify-between gap-3">
      <Text variant="secondary" tone="muted" className="flex-1">{label}</Text>
      <Text variant="body" weight="medium" className="tabular-nums">{value}</Text>
    </View>
  );
}

export function FinancesTaxSummarySections({ tax, compact = false }: {
  tax: TaxSummaryPayload;
  compact?: boolean;
}) {
  const plan = tax.planning;
  const totals = plan?.totals;
  const [expanded, setExpanded] = useState(false);
  const open = (section: string) => router.push({
    pathname: "/settings/money/taxes",
    params: { year: String(tax.year), section },
  } as never);
  const installments = tax.returnFiledAt ? [] : [...(plan?.installments ?? [])].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const next = installments.find(item => item.remaining > 0);
  const missing = plan?.missingInputs ?? [];
  return (
    <View className="gap-4">
      <View className="rounded-2xl border border-border bg-card p-4 gap-3">
        <Text variant="secondary" tone="muted">
          {tax.year} · {tax.returnFiledAt ? "Filed · historical estimate" : plan?.status === "partial" ? "Partial estimate" : "Tax estimate"}
        </Text>
        {totals ? (
          <>
            <Text variant="title" weight="semibold" className="tabular-nums">
              {usd(totals.liability)}
            </Text>
            <Row label="Withholding" value={usd(totals.withholding)} />
            <Row label="Estimated payments" value={usd(totals.paidEstimates)} />
            {totals.otherPayments !== 0 && <Row label="Other payments" value={usd(totals.otherPayments)} />}
            <View className="border-t border-border pt-3 gap-2">
              <Row label="Projected balance due" value={usd(totals.balanceDue)} />
              {totals.refund > 0 && <Row label="Projected refund" value={usd(totals.refund)} />}
              {!tax.returnFiledAt && plan?.planningYear === tax.year && <Row label="Set aside per month" value={usd(totals.monthlySetAside)} />}
            </View>
            {next && <Row label={`${next.jurisdiction} · ${next.status === "overdue" ? "Overdue" : "Due"} ${next.dueDate}`} value={usd(next.remaining)} />}
            <Text variant="caption" tone="muted">
              Based on tax inputs through {plan?.asOf}, not all deposits. Installments are prepayments, not extra tax.
            </Text>
          </>
        ) : (
          <Text variant="body" weight="medium">
            {plan?.status === "unsupported" ? "No verified estimate for this year or location." : "Complete your year setup for an estimate."}
          </Text>
        )}
        {(compact ? missing.slice(0, 2) : missing).map((text, i) => (
          <Text key={i} variant="secondary" tone="muted">{text}</Text>
        ))}
        {compact ? (
          <Button label={totals ? "View tax plan" : "Set up this year"} variant="secondary"
            onPress={() => open(totals ? "plan" : "inputs")} />
        ) : null}
      </View>
      {compact ? (
        <Button label="Documents & filing" variant="quiet" onPress={() => open("filing")} />
      ) : (
        <>
          {plan?.jurisdictions.map(j => (
            <View className="gap-2 rounded-2xl border border-border p-4" key={j.jurisdiction}>
              <Text variant="body" weight="semibold">{j.jurisdiction === "federal" ? "Federal" : j.jurisdiction}</Text>
              <Row label="Estimated tax" value={usd(j.liability)} />
              <Row label="Withheld + paid" value={usd(j.withholding + j.paidEstimates + j.otherPayments)} />
              <Row label={j.refund ? "Expected refund" : "Balance due"} value={usd(j.refund || j.balanceDue)} />
              <Row label="Safe-harbor target" value={usd(j.safeHarbor)} />
              <Text variant="caption" tone="muted">
                {j.safeHarborBasis === "prior_year" ? "Prior-year tax" : j.safeHarborBasis === "below_threshold" ? "Below payment threshold" : "Current-year estimate"}
                {" · "}{usd(j.safeHarborRemaining)} remaining
              </Text>
              {installments.filter(p => p.jurisdiction === j.jurisdiction).map(p => (
                <View key={p.quarter} className="border-t border-border/60 pt-2 gap-1">
                  <Row label={`Q${p.quarter} · ${p.dueDate}`} value={p.status === "covered" ? "Covered" : `${usd(p.remaining)} left`} />
                  <Text variant="caption" tone="muted">
                    {usd(p.credited)} credited of {usd(p.amount)}
                    {p.shortfallAtDeadline ? ` · ${usd(p.shortfallAtDeadline)} short at deadline` : ""}
                  </Text>
                </View>
              ))}
            </View>
          ))}
          <Text variant="secondary" tone="muted">
            {tax.returnFiledAt ? `Filed ${tax.returnFiledAt}` : tax.fileDue
              ? `Federal return: ${tax.fileDueLabel} · If extended: ${tax.extensionDueLabel}. An extension to file does not extend the payment deadline.`
              : "Filing dates are not verified for this year."}
          </Text>
          <Button variant="quiet" label={expanded ? "Hide assumptions" : "How this was calculated"}
            onPress={() => setExpanded(!expanded)} />
          {expanded && (
            <View className="gap-2">
              {tax.activities.map(row => <Row key={row.id} label={row.label} value={row.profitLabel} />)}
              {[...new Set([...(plan?.assumptions ?? []), ...tax.limitations, ...tax.notes])].map(note => (
                <Text key={note} variant="caption" tone="muted">{note}</Text>
              ))}
              {plan?.sources.map(source => (
                <Pressable key={`${source.jurisdiction}:${source.url}`} accessibilityRole="link"
                  className="min-h-11 justify-center" onPress={() => void Linking.openURL(source.url)}>
                  <Text variant="secondary" className="underline">{source.label}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </>
      )}
    </View>
  );
}
