import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react-native";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCSSVariable } from "uniwind";

import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { fetchTaxSummary } from "@/src/finances-client";
import { useNetworkStatus } from "@/src/network-status";
import {
  queryErrorMessage,
  queryKeys,
  showQueryErrorBanner,
} from "@/src/query-client";
import {
  buildTaxTimeline,
  daysUntilLabel,
  type TaxTimelineItem,
} from "@/src/tax-timeline";

function MoneyRow({
  label,
  value,
  mutedColor,
  foregroundColor,
  emphasis,
}: {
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
        gap: 12,
      }}
    >
      <Text
        variant="secondary"
        style={{
          flex: 1,
          color: emphasis ? foregroundColor : mutedColor,
          fontWeight: emphasis ? "500" : undefined,
        }}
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

function urgencyColors(
  item: TaxTimelineItem,
  borderColor?: string,
): { border: string; bg: string; text: string } {
  switch (item.urgency) {
    case "overdue":
      return { border: "#fecaca", bg: "#fef2f2", text: "#b91c1c" };
    case "due_soon":
      return { border: "#fde68a", bg: "#fffbeb", text: "#b45309" };
    case "filed":
      return { border: "#a7f3d0", bg: "#ecfdf5", text: "#047857" };
    default:
      return {
        border: borderColor ?? "#e5e7eb",
        bg: "transparent",
        text: "#6b7280",
      };
  }
}

/** Estimated tax + due-date timeline (old Pearl Finance filings cards). */
export function FinancesTaxPanel() {
  const router = useRouter();
  const nowYear = new Date().getFullYear();
  const [year, setYear] = useState(nowYear);
  const { offline } = useNetworkStatus();
  const borderColor = useCSSVariable("--color-border") as string | undefined;
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const foregroundColor = useCSSVariable("--color-foreground") as
    | string
    | undefined;

  const taxQuery = useQuery({
    queryKey: queryKeys.financesTaxSummary(year),
    queryFn: () => fetchTaxSummary(year),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  const tax = taxQuery.data;
  const loading = taxQuery.isPending && tax === undefined;
  const showError = showQueryErrorBanner(offline, taxQuery.error) && !tax;
  const nextDisabled = year >= nowYear + 1;
  const timeline = useMemo(
    () => (tax ? buildTaxTimeline(tax) : []),
    [tax],
  );

  return (
    <View style={{ gap: 20 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous year"
          onPress={() => setYear((y) => y - 1)}
          hitSlop={8}
          style={{
            width: 36,
            height: 36,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 8,
            borderWidth: 1,
            borderColor,
          }}
        >
          <Icon as={ChevronLeftIcon} className="size-4 text-foreground" />
        </Pressable>
        <Text variant="body" weight="semibold">
          {year}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next year"
          disabled={nextDisabled}
          onPress={() => {
            if (nextDisabled) return;
            setYear((y) => y + 1);
          }}
          hitSlop={8}
          style={{
            width: 36,
            height: 36,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 8,
            borderWidth: 1,
            borderColor,
            opacity: nextDisabled ? 0.35 : 1,
          }}
        >
          <Icon as={ChevronRightIcon} className="size-4 text-foreground" />
        </Pressable>
      </View>

      {loading ? (
        <View style={{ paddingVertical: 40, alignItems: "center" }}>
          <ActivityIndicator />
        </View>
      ) : showError ? (
        <Pressable onPress={() => void taxQuery.refetch()}>
          <Text variant="secondary" style={{ color: mutedColor }}>
            {queryErrorMessage(taxQuery.error, "Failed to load tax.")}
          </Text>
        </Pressable>
      ) : (
        <>
          <View
            style={{
              borderWidth: 1,
              borderColor,
              borderRadius: 12,
              padding: 14,
              gap: 12,
            }}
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
                  const colors = urgencyColors(item, borderColor);
                  return (
                    <View
                      key={item.id}
                      style={{
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.bg,
                        borderRadius: 10,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        gap: 4,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          justifyContent: "space-between",
                          gap: 12,
                        }}
                      >
                        <Text
                          variant="body"
                          weight="medium"
                          style={{ flex: 1, color: foregroundColor }}
                        >
                          {item.title}
                        </Text>
                        <Text
                          variant="caption"
                          weight="medium"
                          style={{ color: colors.text }}
                        >
                          {daysUntilLabel(item)}
                        </Text>
                      </View>
                      <Text variant="caption" style={{ color: mutedColor }}>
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
              gap: 12,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <Text variant="secondary" tone="muted">
                Estimated tax
              </Text>
              {tax?.liability ? (
                <Text variant="title" weight="semibold">
                  {tax.liability.totalLabel}
                </Text>
              ) : null}
            </View>

            {!tax?.liability ? (
              <View style={{ gap: 8 }}>
                <Text variant="secondary" style={{ color: mutedColor }}>
                  {tax?.hasParams === false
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
                      paddingTop: 12,
                    }}
                  >
                    <Text
                      variant="caption"
                      weight="medium"
                      style={{
                        color: mutedColor,
                        textTransform: "uppercase",
                        letterSpacing: 0.4,
                      }}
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
                      paddingTop: 12,
                    }}
                  >
                    <Text
                      variant="caption"
                      weight="medium"
                      style={{
                        color: mutedColor,
                        textTransform: "uppercase",
                        letterSpacing: 0.4,
                      }}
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
      )}
    </View>
  );
}
