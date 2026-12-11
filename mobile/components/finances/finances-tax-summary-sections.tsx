import { useMemo } from "react";
import { Pressable, View } from "react-native";
import { useRouter } from "expo-router";
import { useCSSVariable } from "uniwind";

import { HorizontalBarList } from "@/components/finances/horizontal-bar-list";
import { VerticalBarChart } from "@/components/finances/vertical-bar-chart";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Text } from "@/components/ui/text";
import type { TaxSummaryPayload } from "@/src/finances-client";
import {
  buildTaxTimeline,
  daysUntilLabel,
  type TaxTimelineItem } from "@/src/tax-timeline";

function MoneyRow({
  label,
  value,
  mutedColor,
  foregroundColor,
  emphasis }: {
  readonly label: string;
  readonly value: string;
  readonly mutedColor?: string;
  readonly foregroundColor?: string;
  readonly emphasis?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: 12 }}
    >
      <Text
        variant="secondary"
        style={{
          flex: 1,
          color: emphasis ? foregroundColor : mutedColor,
          fontWeight: emphasis ? "500" : undefined }}
      >
        {label}
      </Text>
      <Text
        variant="body"
        weight={emphasis ? "semibold" : "medium"}
        style={{ color: foregroundColor }}
      >
        {value}
      </Text>
    </View>
  );
}

function urgencyTone(urgency: TaxTimelineItem["urgency"]): BadgeTone {
  switch (urgency) {
    case "overdue":
      return "destructive";
    case "due_soon":
      return "warning";
    case "filed":
      return "success";
    default:
      return "muted";
  }
}

function urgencyBorder(
  urgency: TaxTimelineItem["urgency"],
  tokens: {
    readonly destructive?: string;
    readonly warning?: string;
    readonly success?: string;
    readonly border?: string;
  },
): string | undefined {
  switch (urgency) {
    case "overdue":
      return tokens.destructive ?? tokens.border;
    case "due_soon":
      return tokens.warning ?? tokens.border;
    case "filed":
      return tokens.success ?? tokens.border;
    default:
      return tokens.border;
  }
}

/** Due dates + estimates for embedding under Income. */
export function FinancesTaxSummarySections({
  tax,
  year,
  borderColor,
  mutedColor,
  foregroundColor }: {
  readonly tax: TaxSummaryPayload;
  readonly year: number;
  readonly borderColor?: string;
  readonly mutedColor?: string;
  readonly foregroundColor?: string;
}) {
  const router = useRouter();
  const timeline = useMemo(() => buildTaxTimeline(tax), [tax]);
  const destructiveColor = useCSSVariable("--color-destructive") as
    | string
    | undefined;
  const warningColor = useCSSVariable("--color-warning") as string | undefined;
  const successColor = useCSSVariable("--color-success") as string | undefined;
  const primaryColor = useCSSVariable("--color-primary") as string | undefined;
  const mutedFgColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const resolvedMuted = mutedColor ?? mutedFgColor;

  const byKind = tax.byKind ?? [];
  const curve = tax.owedCurve ?? [];
  const kindColor = (kind: string) =>
    kind === "w2"
      ? successColor
      : kind === "self_employed"
        ? warningColor
        : kind === "investments"
          ? primaryColor
          : kind === "k1"
            ? foregroundColor
            : kind === "rental"
              ? destructiveColor
              : resolvedMuted;

  return (
    <>
      <View
        style={{
          borderWidth: 1,
          borderColor,
          borderRadius: 12,
          padding: 14,
          gap: 12 }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: 12 }}
        >
          <Text variant="secondary" tone="muted">
            Expected tax owed
          </Text>
          {tax.liability ? (
            <Text variant="title" weight="semibold">
              {tax.liability.totalLabel}
            </Text>
          ) : null}
        </View>
        <Text variant="caption" style={{ color: mutedColor }}>
          Cumulative by income type using {year} rates
          {tax.paramsHint ? ` · ${tax.paramsHint}` : ""}.
        </Text>
        {byKind.length === 0 || curve.length === 0 ? (
          <Text variant="secondary" style={{ color: mutedColor }}>
            Add tax activities (W-2, Schedule C, investments, …) to project
            expected tax by income type.
          </Text>
        ) : (
          <View style={{ gap: 16 }}>
            <View style={{ gap: 8 }}>
              <Text
                variant="caption"
                weight="medium"
                style={{
                  color: mutedColor,
                  letterSpacing: 0.4 }}
              >
                By income type
              </Text>
              <HorizontalBarList
                mutedColor={mutedColor}
                foregroundColor={foregroundColor}
                trackColor={borderColor}
                items={byKind.map((row) => ({
                  id: row.kind,
                  label: row.label,
                  value: row.tax,
                  valueLabel: row.taxLabel,
                  color: kindColor(row.kind) }))}
              />
            </View>
            <View style={{ gap: 8 }}>
              <Text
                variant="caption"
                weight="medium"
                style={{
                  color: mutedColor,
                  letterSpacing: 0.4 }}
              >
                Cumulative by month
              </Text>
              <VerticalBarChart
                mutedColor={resolvedMuted}
                foregroundColor={foregroundColor}
                items={curve.map((point) => ({
                  id: `m-${point.month}`,
                  label: point.label,
                  value: point.expectedTotal,
                  valueLabel: point.expectedTotalLabel,
                  color: warningColor }))}
              />
            </View>
          </View>
        )}
      </View>

      <View
        style={{
          borderWidth: 1,
          borderColor,
          borderRadius: 12,
          padding: 14,
          gap: 12 }}
      >
        <Text variant="secondary" tone="muted">
          Due date timeline
        </Text>
        {timeline.length === 0 ? (
          <Text variant="secondary" style={{ color: mutedColor }}>
            No due dates available for this year.
          </Text>
        ) : (
          <View style={{ gap: 8 }}>
            {timeline.map((item) => {
              const itemBorderColor = urgencyBorder(item.urgency, {
                destructive: destructiveColor,
                warning: warningColor,
                success: successColor,
                border: borderColor,
              });
              return (
                <View
                  key={item.id}
                  style={{
                    borderWidth: 1,
                    borderColor: itemBorderColor,
                    borderRadius: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    gap: 4 }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12 }}
                  >
                    <Text
                      variant="body"
                      weight="medium"
                      style={{ flex: 1, color: foregroundColor }}
                    >
                      {item.title}
                    </Text>
                    <Badge
                      label={daysUntilLabel(item)}
                      tone={urgencyTone(item.urgency)}
                    />
                  </View>
                  <Text variant="caption" style={{ color: resolvedMuted }}>
                    Due {item.dueLabel}
                    {item.detail ? ` · ${item.detail}` : ""}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </View>

      <View
        style={{
          borderWidth: 1,
          borderColor,
          borderRadius: 12,
          padding: 14,
          gap: 12 }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: 12 }}
        >
          <Text variant="secondary" tone="muted">
            Estimated tax
          </Text>
          {tax.liability ? (
            <Text variant="title" weight="semibold">
              {tax.liability.totalLabel}
            </Text>
          ) : null}
        </View>

        {!tax.liability ? (
          <View style={{ gap: 8 }}>
            <Text variant="secondary" style={{ color: mutedColor }}>
              {tax.hasParams === false
                ? `Tax rates for ${year} are not loaded yet.`
                : "Set up your tax profile to see estimated liability and quarterly payments."}
            </Text>
            <Pressable
              onPress={() => router.push("/settings/money/tax")}
              hitSlop={8}
            >
              <Text variant="body" weight="medium">
                Open tax settings
              </Text>
            </Pressable>
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            <View style={{ gap: 8 }}>
              <MoneyRow
                label="Federal"
                value={tax.liability.federalLabel}
                mutedColor={mutedColor}
                foregroundColor={foregroundColor}
              />
              <MoneyRow
                label="State"
                value={tax.liability.stateLabel}
                mutedColor={mutedColor}
                foregroundColor={foregroundColor}
              />
              {tax.liability.local > 0.0001 ? (
                <MoneyRow
                  label="Local"
                  value={tax.liability.localLabel}
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                />
              ) : null}
              <MoneyRow
                label="Total estimated"
                value={tax.liability.totalLabel}
                mutedColor={mutedColor}
                foregroundColor={foregroundColor}
                emphasis
              />
              <MoneyRow
                label="Federal safe harbor"
                value={tax.liability.safeHarborFederalLabel}
                mutedColor={mutedColor}
                foregroundColor={foregroundColor}
              />
            </View>

            {tax.quarterly ? (
              <View
                style={{
                  gap: 8,
                  borderTopWidth: 1,
                  borderTopColor: borderColor,
                  paddingTop: 12 }}
              >
                <Text
                  variant="caption"
                  weight="medium"
                  style={{
                    color: mutedColor,
                    letterSpacing: 0.4 }}
                >
                  Quarterly target
                </Text>
                <MoneyRow
                  label="Federal / quarter"
                  value={tax.quarterly.federalLabel}
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                />
                <MoneyRow
                  label="State / quarter"
                  value={tax.quarterly.stateLabel}
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                />
                <MoneyRow
                  label="Total / quarter"
                  value={tax.quarterly.totalLabel}
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                  emphasis
                />
              </View>
            ) : null}

            {tax.remaining ? (
              <View
                style={{
                  gap: 8,
                  borderTopWidth: 1,
                  borderTopColor: borderColor,
                  paddingTop: 12 }}
              >
                <Text
                  variant="caption"
                  weight="medium"
                  style={{
                    color: mutedColor,
                    letterSpacing: 0.4 }}
                >
                  Remaining
                </Text>
                <MoneyRow
                  label="Federal"
                  value={tax.remaining.federalLabel}
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                />
                <MoneyRow
                  label="State"
                  value={tax.remaining.stateLabel}
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                />
                <MoneyRow
                  label="Total remaining"
                  value={tax.remaining.totalLabel}
                  mutedColor={mutedColor}
                  foregroundColor={foregroundColor}
                  emphasis
                />
              </View>
            ) : null}

            <Pressable
              onPress={() => router.push("/settings/money/tax")}
              hitSlop={8}
            >
              <Text variant="secondary" style={{ color: mutedColor }}>
                Edit tax profile
              </Text>
            </Pressable>
          </View>
        )}
      </View>
    </>
  );
}
