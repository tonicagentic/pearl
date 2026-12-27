import { Linking, Pressable, View } from "react-native";

import { Text } from "@/components/ui/text";
import { sumMoney } from "@/lib/finance/report-policy";
import type { TaxSummaryPayload } from "@/src/finances-client";
import { useFinancePush } from "./finance-navigation";
import {
  FinanceButton as Button, AmountRow as Row, Disclosure, FinanceCard, FinanceDivider, FinanceHeadline, FinanceRow, FinanceSection,
  financeDate, money,
} from "./finance-ui";

export const jurisdictionLabel = (code: string) => code === "federal" ? "Federal" : code;

export function FinancesTaxSummarySections({ tax, compact = false }: {
  tax: TaxSummaryPayload;
  compact?: boolean;
}) {
  const openFinance = useFinancePush();
  const plan = tax.planning;
  const totals = plan?.totals;
  const open = (section: string) => openFinance(`/finances/taxes?year=${tax.year}&section=${section}`);
  const installments = tax.returnFiledAt ? [] : [...(plan?.installments ?? [])].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const next = installments.find(item => item.remaining > 0);
  const missing = plan?.missingInputs ?? [];
  const label = tax.returnFiledAt ? `${tax.year} estimate (filed)`
    : plan?.status === "partial" ? `${tax.year} partial estimate` : `${tax.year} estimated tax`;
  return (
    <View className="gap-6">
      <FinanceCard>
        {totals ? (
          <>
            <FinanceHeadline label={label} value={money(totals.liability)} />
            <Row label="Withholding" value={money(totals.withholding)} />
            <Row label="Estimated payments" value={money(totals.paidEstimates)} />
            {totals.otherPayments !== 0 && <Row label="Other payments" value={money(totals.otherPayments)} />}
            <FinanceDivider inset={0} />
            {totals.refund > 0 && !totals.balanceDue ? null
              : <Row label="Projected balance due" value={money(totals.balanceDue)} strong />}
            {totals.refund > 0 && <Row label="Projected refund" value={money(totals.refund)} strong />}
            {!tax.returnFiledAt && plan?.planningYear === tax.year && <Row label="Set aside per month" value={money(totals.monthlySetAside)} />}
            {next && <Row label={`Next payment · ${jurisdictionLabel(next.jurisdiction)}`}
              detail={`${next.status === "overdue" ? "Overdue since" : "Due"} ${financeDate(next.dueDate)}`}
              value={money(next.remaining)} tone={next.status === "overdue" ? "destructive" : "default"} />}
            <Text variant="caption">Based on your tax inputs through {financeDate(plan?.asOf)}.</Text>
          </>
        ) : (
          <View className="gap-1">
            <Text variant="secondary" weight="medium">{tax.year} taxes</Text>
            <Text variant="label" weight="semibold">
              {plan?.status === "unsupported" ? "No estimate available" : "No estimate yet"}
            </Text>
            <Text variant="secondary">
              {plan?.status === "unsupported" ? "Pearl can’t estimate taxes for this year or location yet."
                : "Add your filing status and income to see an estimate."}
            </Text>
          </View>
        )}
        {(compact ? missing.slice(0, 2) : missing).map((text, i) => (
          <Text key={i} variant="secondary">{text}</Text>
        ))}
        {compact ? (
          <Button label={totals ? "View tax plan" : "Set up taxes"} variant={totals ? "secondary" : "primary"}
            onPress={() => open(totals ? "plan" : "inputs")} />
        ) : null}
      </FinanceCard>
      {compact ? (
        <FinanceCard flush>
          <FinanceRow title="Tax inputs" subtitle="Income, deductions, and withholding" onPress={() => open("inputs")} />
          <FinanceRow divider title="Estimated payments" subtitle="Record quarterly payments" onPress={() => open("payments")} />
          <FinanceRow divider title="Documents & filing" subtitle="W-2s, 1099s, and filing checklist" onPress={() => open("filing")} />
        </FinanceCard>
      ) : (
        <>
          {plan?.jurisdictions.length ? (
            <FinanceSection title="By jurisdiction">
              {plan.jurisdictions.map(j => (
                <FinanceCard className="gap-2" key={j.jurisdiction}>
                  <Text variant="detail" weight="semibold">{jurisdictionLabel(j.jurisdiction)}</Text>
                  <Row label="Estimated tax" value={money(j.liability)} />
                  <Row label="Withheld and paid" value={money(sumMoney([j.withholding, j.paidEstimates, j.otherPayments]))} />
                  <Row label={j.refund ? "Expected refund" : "Balance due"} value={money(j.refund || j.balanceDue)} strong />
                  <Row label="Safe-harbor target" value={money(j.safeHarbor)}
                    detail={`${j.safeHarborBasis === "prior_year" ? "Based on last year" : j.safeHarborBasis === "below_threshold" ? "Below payment threshold" : "Based on this year"} · ${money(j.safeHarborRemaining)} remaining`} />
                  {installments.filter(p => p.jurisdiction === j.jurisdiction).map(p => (
                    <View key={p.quarter} className="border-t border-border/60 pt-2">
                      <Row label={`Q${p.quarter} · ${financeDate(p.dueDate)}`}
                        value={p.status === "covered" ? "Covered" : `${money(p.remaining)} left`}
                        tone={p.status === "overdue" ? "destructive" : "default"}
                        detail={`${money(p.credited)} paid of ${money(p.amount)}${p.shortfallAtDeadline ? ` · ${money(p.shortfallAtDeadline)} short at deadline` : ""}`} />
                    </View>
                  ))}
                </FinanceCard>
              ))}
            </FinanceSection>
          ) : null}
          <FinanceCard>
            <Text variant="detail" weight="semibold">Filing deadline</Text>
            {tax.returnFiledAt ? <Row label="Filed" value={financeDate(tax.returnFiledAt, { year: true })} />
              : tax.fileDue ? <>
                <Row label="Federal return" value={tax.fileDueLabel ?? financeDate(tax.fileDue, { year: true })} />
                {tax.extensionDueLabel ? <Row label="With extension" value={tax.extensionDueLabel} /> : null}
                <Text variant="caption">An extension to file doesn’t extend the payment deadline.</Text>
              </> : <Text variant="secondary">Filing dates aren’t available for this year.</Text>}
          </FinanceCard>
          <Disclosure label="How this was calculated">
            <FinanceCard className="gap-2">
              {tax.activities.map(row => <Row key={row.id} label={row.label} value={row.profitLabel} />)}
              {[...new Set([...(plan?.assumptions ?? []), ...tax.limitations, ...tax.notes])].map(note => (
                <Text key={note} variant="caption">{note}</Text>
              ))}
              {plan?.sources.map(source => (
                <Pressable key={`${source.jurisdiction}:${source.url}`} accessibilityRole="link"
                  className="min-h-9 justify-center" onPress={() => void Linking.openURL(source.url)}>
                  <Text variant="secondary" tone="default" className="underline">{source.label}</Text>
                </Pressable>
              ))}
            </FinanceCard>
          </Disclosure>
        </>
      )}
    </View>
  );
}
